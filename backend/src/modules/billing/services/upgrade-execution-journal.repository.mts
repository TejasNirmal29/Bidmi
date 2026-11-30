import { createHash, randomUUID } from "node:crypto";
import type { Pool } from "pg";

export type ReplacementUpgradeState =
  | "PREPARATION_ONLY" | "PREPARED" | "DIFFERENTIAL_PENDING" | "DIFFERENTIAL_VERIFIED"
  | "REPLACEMENT_CREATE_PENDING" | "REPLACEMENT_AUTH_PENDING" | "REPLACEMENT_ACTIVE"
  | "OLD_CANCEL_PENDING" | "COMPLETED" | "RECONCILIATION_REQUIRED" | "FAILED" | "WITHDRAWN";

export interface ReplacementUpgradeJournalInput {
  organizationId: string;
  subscriptionId: string;
  quoteId: string;
  idempotencyKey: string;
  sourceProviderSubscriptionId: string;
  sourcePlanId: string;
  destinationPlanId: string;
  paymentMethod: string;
  consentVersion: string;
  policyVersion: string;
  consent: Readonly<Record<string, unknown>>;
}

export interface UpgradeJournalLease {
  leaseToken: string;
  fencingGeneration: bigint;
  leaseExpiresAt: Date;
}

export type ReplacementUpgradeProviderStep =
  | "DIFFERENTIAL_PAYMENT"
  | "REPLACEMENT_SUBSCRIPTION"
  | "REPLACEMENT_AUTHORIZATION"
  | "OLD_SUBSCRIPTION_CANCELLATION";

export type ProviderStepIntentResult =
  | { dispatch: true; stepId: string; status: "INTENT_COMMITTED" }
  | { dispatch: false; stepId: string; status: "INTENT_COMMITTED" | "AMBIGUOUS" | "CONFIRMED" | "FAILED_BEFORE_DISPATCH" };

const openStates = ["PREPARATION_ONLY", "PREPARED", "DIFFERENTIAL_PENDING", "DIFFERENTIAL_VERIFIED", "REPLACEMENT_CREATE_PENDING", "REPLACEMENT_AUTH_PENDING", "REPLACEMENT_ACTIVE", "OLD_CANCEL_PENDING", "RECONCILIATION_REQUIRED"] as const;
const allowedTransitions: Readonly<Record<string, readonly string[]>> = {
  PREPARATION_ONLY: ["PREPARED", "WITHDRAWN"],
  PREPARED: ["DIFFERENTIAL_PENDING", "REPLACEMENT_CREATE_PENDING", "WITHDRAWN", "FAILED"],
  DIFFERENTIAL_PENDING: ["DIFFERENTIAL_VERIFIED", "RECONCILIATION_REQUIRED", "FAILED", "WITHDRAWN"],
  DIFFERENTIAL_VERIFIED: ["REPLACEMENT_CREATE_PENDING", "FAILED", "WITHDRAWN"],
  REPLACEMENT_CREATE_PENDING: ["REPLACEMENT_AUTH_PENDING", "RECONCILIATION_REQUIRED", "FAILED"],
  REPLACEMENT_AUTH_PENDING: ["REPLACEMENT_ACTIVE", "RECONCILIATION_REQUIRED", "FAILED"],
  REPLACEMENT_ACTIVE: ["OLD_CANCEL_PENDING", "RECONCILIATION_REQUIRED"],
  OLD_CANCEL_PENDING: ["COMPLETED", "RECONCILIATION_REQUIRED"],
  RECONCILIATION_REQUIRED: ["DIFFERENTIAL_VERIFIED", "REPLACEMENT_AUTH_PENDING", "REPLACEMENT_ACTIVE", "OLD_CANCEL_PENDING", "COMPLETED", "FAILED"],
};

const stepState: Readonly<Record<ReplacementUpgradeProviderStep, string>> = {
  DIFFERENTIAL_PAYMENT: "DIFFERENTIAL_PENDING",
  REPLACEMENT_SUBSCRIPTION: "REPLACEMENT_CREATE_PENDING",
  REPLACEMENT_AUTHORIZATION: "REPLACEMENT_AUTH_PENDING",
  OLD_SUBSCRIPTION_CANCELLATION: "OLD_CANCEL_PENDING",
};

const confirmedNextState: Readonly<Record<ReplacementUpgradeProviderStep, string>> = {
  DIFFERENTIAL_PAYMENT: "DIFFERENTIAL_VERIFIED",
  REPLACEMENT_SUBSCRIPTION: "REPLACEMENT_AUTH_PENDING",
  REPLACEMENT_AUTHORIZATION: "REPLACEMENT_ACTIVE",
  OLD_SUBSCRIPTION_CANCELLATION: "COMPLETED",
};

function fingerprint(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** PostgreSQL-backed, tenant-scoped journal. It persists preparation and recovery
 * state only; it is deliberately not wired to an external provider or billing gate. */
export class PostgresUpgradeExecutionJournalRepository {
  constructor(private readonly pool: Pool, private readonly syntheticTransitionTestsEnabled = false) {}

  async createPreparation(input: ReplacementUpgradeJournalInput): Promise<{ id: string; status: "PREPARATION_ONLY"; consentFingerprint: string }> {
    if (!input.organizationId.trim() || !input.subscriptionId.trim() || !input.quoteId.trim() || !input.idempotencyKey.trim()) {
      throw new TypeError("Upgrade preparation scope and idempotency key are required");
    }
    if (!input.consentVersion.trim() || !input.policyVersion.trim() || !input.sourceProviderSubscriptionId.trim() ||
        !input.sourcePlanId.trim() || !input.destinationPlanId.trim()) throw new TypeError("Upgrade preparation evidence is incomplete");
    const consentFingerprint = fingerprint({ ...input.consent, organizationId: input.organizationId, consentVersion: input.consentVersion });
    const operationFingerprint = fingerprint({
      organizationId: input.organizationId, subscriptionId: input.subscriptionId, quoteId: input.quoteId,
      sourceProviderSubscriptionId: input.sourceProviderSubscriptionId, sourcePlanId: input.sourcePlanId,
      destinationPlanId: input.destinationPlanId, paymentMethod: input.paymentMethod,
      consentFingerprint, policyVersion: input.policyVersion,
    });
    const id = randomUUID();
    const result = await this.pool.query<{ id: string; status: "PREPARATION_ONLY"; consentFingerprint: string }>(`
      INSERT INTO billing_upgrade_execution_operations
        (id,"organizationId","subscriptionId","quoteId","idempotencyKey","operationFingerprint","workflow","status",
         "sourceProviderSubscriptionId","sourcePlanId","destinationPlanId","paymentMethod","consentVersion",
         "consentFingerprint","consentSnapshot","policyVersion")
      SELECT $1,$2,$3,$4,$5,$6,'REPLACEMENT','PREPARATION_ONLY',$7,$8,$9,$10,$11,$12,$13::jsonb,$14
      WHERE EXISTS (SELECT 1 FROM billing_upgrade_quotes q WHERE q.id=$4 AND q."organizationId"=$2
        AND q.status='DEMONSTRATION' AND q.authoritative=FALSE AND q.chargeable=FALSE)
      ON CONFLICT ("organizationId","idempotencyKey") DO NOTHING
      RETURNING id,status,"consentFingerprint"`, [id, input.organizationId, input.subscriptionId, input.quoteId,
      input.idempotencyKey, operationFingerprint, input.sourceProviderSubscriptionId, input.sourcePlanId,
      input.destinationPlanId, input.paymentMethod, input.consentVersion, consentFingerprint,
      JSON.stringify(input.consent), input.policyVersion]);
    if (result.rowCount === 1) return result.rows[0]!;
    const existing = await this.pool.query<{ id: string; status: ReplacementUpgradeState; operationFingerprint: string; consentFingerprint: string }>(`
      SELECT id,status,"operationFingerprint","consentFingerprint" FROM billing_upgrade_execution_operations
      WHERE "organizationId"=$1 AND "idempotencyKey"=$2`, [input.organizationId, input.idempotencyKey]);
    if (existing.rowCount !== 1) throw new Error("UPGRADE_PREPARATION_REQUIRES_TENANT_SCOPED_DEMONSTRATION_QUOTE");
    if (existing.rows[0]!.operationFingerprint !== operationFingerprint || existing.rows[0]!.consentFingerprint !== consentFingerprint) {
      throw new Error("UPGRADE_PREPARATION_IDEMPOTENCY_CONFLICT");
    }
    return { id: existing.rows[0]!.id, status: "PREPARATION_ONLY", consentFingerprint: existing.rows[0]!.consentFingerprint };
  }

  async claimLease(input: { organizationId: string; operationId: string; leaseMs: number }): Promise<UpgradeJournalLease | null> {
    if (!Number.isSafeInteger(input.leaseMs) || input.leaseMs < 250 || input.leaseMs > 60_000) throw new RangeError("Invalid upgrade journal lease duration");
    const token = randomUUID();
    const result = await this.pool.query<{ fencingGeneration: string; leaseExpiresAt: Date }>(`
      UPDATE billing_upgrade_execution_operations
      SET "leaseToken"=$3,"leaseExpiresAt"=clock_timestamp()+($4::bigint * interval '1 millisecond'),
          "fencingGeneration"="fencingGeneration"+1,"stateVersion"="stateVersion"+1,"updatedAt"=clock_timestamp()
      WHERE id=$1 AND "organizationId"=$2 AND status=ANY($5::text[])
        AND ("leaseToken" IS NULL OR "leaseExpiresAt" <= clock_timestamp())
      RETURNING "fencingGeneration"::text,"leaseExpiresAt"`, [input.operationId,input.organizationId,token,input.leaseMs,[...openStates]]);
    if (result.rowCount !== 1) return null;
    return { leaseToken: token, fencingGeneration: BigInt(result.rows[0]!.fencingGeneration), leaseExpiresAt: result.rows[0]!.leaseExpiresAt };
  }

  async heartbeat(input: { organizationId: string; operationId: string; lease: UpgradeJournalLease; leaseMs: number }): Promise<boolean> {
    const result = await this.pool.query(`UPDATE billing_upgrade_execution_operations
      SET "leaseExpiresAt"=clock_timestamp()+($5::bigint * interval '1 millisecond'),"updatedAt"=clock_timestamp()
      WHERE id=$1 AND "organizationId"=$2 AND "leaseToken"=$3 AND "fencingGeneration"=$4
        AND "leaseExpiresAt">clock_timestamp() AND status=ANY($6::text[])`,
    [input.operationId,input.organizationId,input.lease.leaseToken,input.lease.fencingGeneration.toString(),input.leaseMs,[...openStates]]);
    return result.rowCount === 1;
  }

  async releaseLease(input: { organizationId: string; operationId: string; lease: UpgradeJournalLease }): Promise<boolean> {
    const result = await this.pool.query(`UPDATE billing_upgrade_execution_operations
      SET "leaseToken"=NULL,"leaseExpiresAt"=NULL,"stateVersion"="stateVersion"+1,"updatedAt"=clock_timestamp()
      WHERE id=$1 AND "organizationId"=$2 AND "leaseToken"=$3 AND "fencingGeneration"=$4 AND "leaseExpiresAt">clock_timestamp()`,
    [input.operationId,input.organizationId,input.lease.leaseToken,input.lease.fencingGeneration.toString()]);
    return result.rowCount === 1;
  }

  /** This transition API is opt-in for isolated synthetic tests only. Runtime callers
   * have no composition path to set this flag; all financial gates remain closed. */
  async transitionSyntheticState(input: {
    organizationId: string; operationId: string; lease: UpgradeJournalLease;
    from: string; to: string; evidence?: Record<string, unknown>;
  }): Promise<boolean> {
    this.requireSyntheticTestTransition();
    if (!allowedTransitions[input.from]?.includes(input.to)) throw new Error(`INVALID_UPGRADE_OPERATION_TRANSITION:${input.from}->${input.to}`);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const parent = await client.query(`UPDATE billing_upgrade_execution_operations
        SET status=$6,"stateVersion"="stateVersion"+1,"attemptCount"=CASE WHEN $6 IN ('DIFFERENTIAL_PENDING','REPLACEMENT_CREATE_PENDING','REPLACEMENT_AUTH_PENDING','OLD_CANCEL_PENDING') THEN "attemptCount"+1 ELSE "attemptCount" END,
          "lastErrorCode"=NULL,"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND status=$5 AND "leaseToken"=$3 AND "fencingGeneration"=$4
          AND "leaseExpiresAt">clock_timestamp()`,
      [input.operationId,input.organizationId,input.lease.leaseToken,input.lease.fencingGeneration.toString(),input.from,input.to]);
      if (parent.rowCount !== 1) { await client.query("ROLLBACK"); return false; }
      await client.query("COMMIT");
      return true;
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
    finally { client.release(); }
  }

  /** Persist intent before a provider call. Returning dispatch:false is mandatory
   * on replay: caller must reconcile with read-only provider evidence. */
  async commitProviderStepIntent(input: {
    organizationId: string; operationId: string; lease: UpgradeJournalLease;
    step: ReplacementUpgradeProviderStep; idempotencyKey: string; requestFingerprint: string;
  }): Promise<ProviderStepIntentResult> {
    this.requireSyntheticTestTransition();
    if (!input.idempotencyKey.trim() || !input.requestFingerprint.trim()) throw new TypeError("Provider step idempotency and request fingerprint are required");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const parent = await client.query<{ status: string }>(`SELECT status FROM billing_upgrade_execution_operations
        WHERE id=$1 AND "organizationId"=$2 AND "leaseToken"=$3 AND "fencingGeneration"=$4
          AND "leaseExpiresAt">clock_timestamp() FOR UPDATE`,
      [input.operationId,input.organizationId,input.lease.leaseToken,input.lease.fencingGeneration.toString()]);
      if (parent.rowCount !== 1 || parent.rows[0]!.status !== stepState[input.step]) {
        await client.query("ROLLBACK");
        throw new Error("UPGRADE_PROVIDER_INTENT_REQUIRES_CURRENT_LEASE_AND_STATE");
      }
      const id = randomUUID();
      const inserted = await client.query<{ id: string; status: string }>(`INSERT INTO billing_upgrade_provider_steps
        (id,"organizationId","operationId",step,"idempotencyKey","requestFingerprint",status)
        VALUES ($1,$2,$3,$4,$5,$6,'INTENT_COMMITTED')
        ON CONFLICT DO NOTHING RETURNING id,status`,
      [id,input.organizationId,input.operationId,input.step,input.idempotencyKey,input.requestFingerprint]);
      if (inserted.rowCount === 1) {
        const marked = await client.query(`UPDATE billing_upgrade_execution_operations
          SET "mutationDispatchedAt"=COALESCE("mutationDispatchedAt",clock_timestamp()),"stateVersion"="stateVersion"+1,"updatedAt"=clock_timestamp()
          WHERE id=$1 AND "organizationId"=$2 AND "leaseToken"=$3 AND "fencingGeneration"=$4 AND "leaseExpiresAt">clock_timestamp() AND status=$5`,
        [input.operationId,input.organizationId,input.lease.leaseToken,input.lease.fencingGeneration.toString(),stepState[input.step]]);
        if (marked.rowCount !== 1) throw new Error("UPGRADE_PROVIDER_INTENT_LEASE_FENCING_REJECTED");
        await client.query("COMMIT");
        return { dispatch: true, stepId: inserted.rows[0]!.id, status: "INTENT_COMMITTED" };
      }
      const existing = await client.query<{ id: string; status: ProviderStepIntentResult["status"]; requestFingerprint: string; idempotencyKey: string }>(`
        SELECT id,status,"requestFingerprint","idempotencyKey" FROM billing_upgrade_provider_steps
        WHERE "organizationId"=$1 AND "operationId"=$2 AND step=$3 FOR UPDATE`,
      [input.organizationId,input.operationId,input.step]);
      if (existing.rowCount !== 1 || existing.rows[0]!.requestFingerprint !== input.requestFingerprint || existing.rows[0]!.idempotencyKey !== input.idempotencyKey) {
        throw new Error("UPGRADE_PROVIDER_STEP_IDEMPOTENCY_CONFLICT");
      }
      await client.query("COMMIT");
      return { dispatch: false, stepId: existing.rows[0]!.id, status: existing.rows[0]!.status };
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
    finally { client.release(); }
  }

  /** Confirms a provider mutation only with a live lease; the provider response
   * and parent state transition commit atomically. A stale process must reconcile. */
  async recordProviderStepConfirmed(input: {
    organizationId: string; operationId: string; stepId: string; step: ReplacementUpgradeProviderStep;
    lease: UpgradeJournalLease; providerObjectId: string | null; responseFingerprint: string;
    responseSnapshot: Record<string, unknown>; confirmationSource: "DIRECT_RESPONSE" | "READ_ONLY_RECONCILIATION";
  }): Promise<boolean> {
    this.requireSyntheticTestTransition();
    if (!input.responseFingerprint.trim()) throw new TypeError("Verified provider response fingerprint is required");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const updatedStep = await client.query(`UPDATE billing_upgrade_provider_steps
        SET status='CONFIRMED',"providerObjectId"=$7,"responseFingerprint"=$8,"responseSnapshot"=$9::jsonb,
          "confirmedAt"=clock_timestamp(),"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND "operationId"=$3 AND step=$4 AND status IN ('INTENT_COMMITTED','AMBIGUOUS')
          AND EXISTS (SELECT 1 FROM billing_upgrade_execution_operations op
            WHERE op.id=$3 AND op."organizationId"=$2 AND op."leaseToken"=$5 AND op."fencingGeneration"=$6
              AND op."leaseExpiresAt">clock_timestamp())`,
      [input.stepId,input.organizationId,input.operationId,input.step,input.lease.leaseToken,input.lease.fencingGeneration.toString(),input.providerObjectId,input.responseFingerprint,JSON.stringify({ ...input.responseSnapshot, confirmationSource: input.confirmationSource })]);
      if (updatedStep.rowCount !== 1) { await client.query("ROLLBACK"); return false; }
      const parent = await client.query(`UPDATE billing_upgrade_execution_operations
        SET status=$6,"stateVersion"="stateVersion"+1,"updatedAt"=clock_timestamp(),"lastErrorCode"=NULL
        WHERE id=$1 AND "organizationId"=$2 AND status=$5 AND "leaseToken"=$3 AND "fencingGeneration"=$4 AND "leaseExpiresAt">clock_timestamp()`,
      [input.operationId,input.organizationId,input.lease.leaseToken,input.lease.fencingGeneration.toString(),stepState[input.step],confirmedNextState[input.step]]);
      if (parent.rowCount !== 1) { await client.query("ROLLBACK"); return false; }
      await client.query("COMMIT");
      return true;
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
    finally { client.release(); }
  }

  async markProviderStepAmbiguous(input: {
    organizationId: string; operationId: string; stepId: string; lease: UpgradeJournalLease; errorCode: string;
  }): Promise<boolean> {
    this.requireSyntheticTestTransition();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const step = await client.query(`UPDATE billing_upgrade_provider_steps SET status='AMBIGUOUS',"errorCode"=$6,"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND "operationId"=$3 AND status='INTENT_COMMITTED'
          AND EXISTS (SELECT 1 FROM billing_upgrade_execution_operations op
            WHERE op.id=$3 AND op."organizationId"=$2 AND op."leaseToken"=$4 AND op."fencingGeneration"=$5
              AND op."leaseExpiresAt">clock_timestamp())`,
      [input.stepId,input.organizationId,input.operationId,input.lease.leaseToken,input.lease.fencingGeneration.toString(),input.errorCode]);
      if (step.rowCount !== 1) { await client.query("ROLLBACK"); return false; }
      const parent = await client.query(`UPDATE billing_upgrade_execution_operations
        SET status='RECONCILIATION_REQUIRED',"stateVersion"="stateVersion"+1,"lastErrorCode"=$5,"updatedAt"=clock_timestamp()
        WHERE id=$1 AND "organizationId"=$2 AND "leaseToken"=$3 AND "fencingGeneration"=$4 AND "leaseExpiresAt">clock_timestamp()
          AND status IN ('DIFFERENTIAL_PENDING','REPLACEMENT_CREATE_PENDING','REPLACEMENT_AUTH_PENDING','OLD_CANCEL_PENDING')`,
      [input.operationId,input.organizationId,input.lease.leaseToken,input.lease.fencingGeneration.toString(),input.errorCode]);
      if (parent.rowCount !== 1) { await client.query("ROLLBACK"); return false; }
      await client.query("COMMIT");
      return true;
    } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
    finally { client.release(); }
  }

  private requireSyntheticTestTransition(): void {
    if (!this.syntheticTransitionTestsEnabled) throw new Error("UPGRADE_EXECUTION_TRANSITIONS_DISABLED_PENDING_FINANCE_TAX_AND_PROVIDER_APPROVAL");
  }

  async getByIdempotency(input: { organizationId: string; idempotencyKey: string }) {
    const result = await this.pool.query(`SELECT id,status,"operationFingerprint","consentFingerprint","fencingGeneration","stateVersion","mutationDispatchedAt","creditReservationId","invoiceState","invoiceId","entitlementActivatedAt"
      FROM billing_upgrade_execution_operations WHERE "organizationId"=$1 AND "idempotencyKey"=$2`, [input.organizationId,input.idempotencyKey]);
    return result.rows[0] ?? null;
  }

  async listRecoverable(limit = 100) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) throw new RangeError("Invalid recovery page size");
    const result = await this.pool.query(`SELECT id,"organizationId",status,"sourceProviderSubscriptionId","replacementProviderSubscriptionId",
        "fencingGeneration","stateVersion","mutationDispatchedAt","nextRetryAt"
      FROM billing_upgrade_execution_operations
      WHERE status NOT IN ('PREPARATION_ONLY','COMPLETED','FAILED','WITHDRAWN')
        AND ("leaseToken" IS NULL OR "leaseExpiresAt" <= clock_timestamp())
        AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= clock_timestamp())
      ORDER BY "updatedAt" ASC LIMIT $1`, [limit]);
    return result.rows;
  }
}
