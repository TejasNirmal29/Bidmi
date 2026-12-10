import { randomUUID } from "node:crypto";
import type { Pool } from "pg";

export type BillingProviderOperationType = "CUSTOMER_CREATE" | "SUBSCRIPTION_CREATE" | "SUBSCRIPTION_CANCEL" | "SUBSCRIPTION_UPDATE";
export type BillingProviderOperationState = "PENDING" | "SUBMITTED" | "SUCCEEDED" | "AMBIGUOUS" | "FAILED" | "RECONCILIATION_REQUIRED";
export type PersistedBillingProviderMode = "DISABLED" | "RAZORPAY_TEST" | "RAZORPAY_LIVE";
export type BillingProduct = "BIDMI_CORE" | "IRAVYA_PROCUREMENT";

export interface BillingProviderOperation {
  id: string;
  organizationId: string;
  product: BillingProduct;
  operationType: BillingProviderOperationType;
  idempotencyKey: string;
  providerMode: PersistedBillingProviderMode;
  providerObjectId: string | null;
  targetProviderObjectId: string | null;
  requestFingerprint: string;
  state: BillingProviderOperationState;
  attemptCount: number;
  reconciliationStatus: string;
}

export class ProviderOperationConflictError extends Error {
  constructor(message = "Provider operation idempotency key was reused with different request data") {
    super(message);
    this.name = "ProviderOperationConflictError";
  }
}

export class UnsupportedBillingProductOperationError extends Error {
  constructor() {
    super("New provider operations are supported only for BID MI Core subscriptions");
    this.name = "UnsupportedBillingProductOperationError";
  }
}

export class ProviderOperationReconciliationRequiredError extends Error {
  constructor(readonly operationId: string) {
    super("Provider operation is unresolved; reconcile it before retrying");
    this.name = "ProviderOperationReconciliationRequiredError";
  }
}

export class PostgresBillingProviderOperationStore {
  constructor(private readonly pool: Pool) {}

  async reserve(input: Omit<BillingProviderOperation, "id" | "providerObjectId" | "targetProviderObjectId" | "state" | "attemptCount" | "reconciliationStatus"> & { targetProviderObjectId?: string | null; deduplicateFingerprint?: boolean }): Promise<{ operation: BillingProviderOperation; created: boolean }> {
    // Keep the historical product discriminator readable for reconciliation,
    // but do not create new Procurement subscription/payment operations.
    if (input.product !== "BIDMI_CORE") throw new UnsupportedBillingProductOperationError();
    if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 200) throw new TypeError("Idempotency key must contain 1 to 200 characters");
    if (!/^[a-f0-9]{64}$/.test(input.requestFingerprint)) throw new TypeError("Request fingerprint must be a SHA-256 hex digest");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      if (input.deduplicateFingerprint) {
        await client.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", [input.organizationId, `${input.product}:${input.operationType}:${input.requestFingerprint}`]);
        const matching = await client.query<BillingProviderOperation>(`
          SELECT id,"organizationId",product,"operationType","idempotencyKey","providerMode","providerObjectId","targetProviderObjectId","requestFingerprint",state,"attemptCount","reconciliationStatus"
          FROM billing_provider_operations
          WHERE "organizationId"=$1 AND product=$2::"BillingProduct" AND "operationType"=$3::"BillingProviderOperationType" AND "requestFingerprint"=$4 AND state != 'FAILED'
          ORDER BY "createdAt" ASC LIMIT 1 FOR UPDATE
        `, [input.organizationId, input.product, input.operationType, input.requestFingerprint]);
        if (matching.rows[0]) {
          const operation = matching.rows[0];
          if (operation.providerMode !== input.providerMode) throw new ProviderOperationConflictError("Provider operation cannot be replayed in a different provider mode");
          await client.query("COMMIT");
          return { operation, created: false };
        }
      }
      const inserted = await client.query<BillingProviderOperation>(`
        INSERT INTO billing_provider_operations
          (id,"organizationId",product,"operationType","idempotencyKey","providerMode","providerObjectId","targetProviderObjectId","requestFingerprint","state","attemptCount","reconciliationStatus","createdAt","updatedAt")
        VALUES ($1,$2,$3::"BillingProduct",$4::"BillingProviderOperationType",$5,$6::"BillingProviderMode",NULL,$7,$8,'PENDING',0,'NOT_REQUIRED',now(),now())
        ON CONFLICT ("organizationId",product,"operationType","idempotencyKey") DO NOTHING
        RETURNING id,"organizationId",product,"operationType","idempotencyKey","providerMode","providerObjectId","targetProviderObjectId","requestFingerprint",state,"attemptCount","reconciliationStatus"
      `, [randomUUID(), input.organizationId, input.product, input.operationType, input.idempotencyKey, input.providerMode, input.targetProviderObjectId ?? null, input.requestFingerprint]);
      let operation = inserted.rows[0];
      const created = Boolean(operation);
      if (!operation) {
        const existing = await client.query<BillingProviderOperation>(`
          SELECT id,"organizationId",product,"operationType","idempotencyKey","providerMode","providerObjectId","targetProviderObjectId","requestFingerprint",state,"attemptCount","reconciliationStatus"
          FROM billing_provider_operations
          WHERE "organizationId"=$1 AND product=$2::"BillingProduct" AND "operationType"=$3::"BillingProviderOperationType" AND "idempotencyKey"=$4
          FOR UPDATE
        `, [input.organizationId, input.product, input.operationType, input.idempotencyKey]);
        operation = existing.rows[0];
        if (!operation) throw new Error("Provider operation reservation disappeared");
        if (operation.requestFingerprint !== input.requestFingerprint || operation.providerMode !== input.providerMode || operation.product !== input.product) throw new ProviderOperationConflictError();
      }
      await client.query("COMMIT");
      return { operation, created };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async markSubmitted(id: string): Promise<void> {
    const result = await this.pool.query(`
      UPDATE billing_provider_operations SET state='SUBMITTED',"attemptCount"="attemptCount"+1,
        "lastAttemptAt"=now(),"updatedAt"=now()
      WHERE id=$1 AND state='PENDING' AND "attemptCount"=0
    `, [id]);
    if (result.rowCount !== 1) throw new ProviderOperationReconciliationRequiredError(id);
  }

  async markSucceeded(id: string, providerObjectId: string | null, targetProviderObjectId?: string | null): Promise<void> {
    const result = await this.pool.query(`
      UPDATE billing_provider_operations SET state='SUCCEEDED',"providerObjectId"=$2,"targetProviderObjectId"=COALESCE($3,"targetProviderObjectId"),
        "lastErrorCategory"=NULL,"reconciliationStatus"='RECONCILED',"updatedAt"=now()
      WHERE id=$1 AND state='SUBMITTED'
    `, [id, providerObjectId, targetProviderObjectId ?? null]);
    if (result.rowCount !== 1) throw new ProviderOperationReconciliationRequiredError(id);
  }

  async markSucceededMismatch(id: string, note: string): Promise<void> {
    const result = await this.pool.query(`
      UPDATE billing_provider_operations SET state='RECONCILIATION_REQUIRED',
        "reconciliationStatus"='OPERATOR_REQUIRED',"reconciliationNote"=$2,"updatedAt"=now()
      WHERE id=$1 AND "operationType" IN ('SUBSCRIPTION_CANCEL','SUBSCRIPTION_UPDATE') AND state='SUCCEEDED'
    `, [id, note.slice(0, 300)]);
    if (result.rowCount !== 1) throw new ProviderOperationReconciliationRequiredError(id);
  }

  async requireSubscriptionAttachmentReconciliation(id: string, note: string): Promise<void> {
    const result = await this.pool.query(`
      UPDATE billing_provider_operations SET state='RECONCILIATION_REQUIRED',
        "reconciliationStatus"='OPERATOR_REQUIRED',"reconciliationNote"=$2,"updatedAt"=now()
      WHERE id=$1 AND "operationType"='SUBSCRIPTION_CREATE' AND state='SUCCEEDED' AND "providerObjectId" IS NOT NULL
    `, [id, note.slice(0, 300)]);
    if (result.rowCount !== 1) throw new ProviderOperationReconciliationRequiredError(id);
  }

  async markAmbiguous(id: string, errorCategory: string): Promise<void> {
    const result = await this.pool.query(`
      UPDATE billing_provider_operations SET state='AMBIGUOUS',"lastErrorCategory"=$2,
        "reconciliationStatus"='PENDING',"updatedAt"=now()
      WHERE id=$1 AND state='SUBMITTED'
    `, [id, errorCategory.slice(0, 80)]);
    if (result.rowCount !== 1) throw new ProviderOperationReconciliationRequiredError(id);
  }

  async markFailed(id: string, errorCategory: string): Promise<void> {
    const result = await this.pool.query(`
      UPDATE billing_provider_operations SET state='FAILED',"lastErrorCategory"=$2,
        "reconciliationStatus"='NOT_REQUIRED',"updatedAt"=now()
      WHERE id=$1 AND state='SUBMITTED'
    `, [id, errorCategory.slice(0, 80)]);
    if (result.rowCount !== 1) throw new ProviderOperationReconciliationRequiredError(id);
  }

  async listReconciliationCandidates(limit = 100, providerMode?: PersistedBillingProviderMode, product?: BillingProduct): Promise<BillingProviderOperation[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw new RangeError("limit must be between 1 and 500");
    const result = await this.pool.query<BillingProviderOperation>(`
      SELECT id,"organizationId",product,"operationType","idempotencyKey","providerMode","providerObjectId","targetProviderObjectId","requestFingerprint",state,"attemptCount","reconciliationStatus"
      FROM billing_provider_operations
      WHERE (state IN ('PENDING','SUBMITTED','AMBIGUOUS','RECONCILIATION_REQUIRED') OR "reconciliationStatus"='PENDING')
        AND ($2::"BillingProviderMode" IS NULL OR "providerMode"=$2::"BillingProviderMode")
        AND ($3::"BillingProduct" IS NULL OR product=$3::"BillingProduct")
      ORDER BY "updatedAt" ASC LIMIT $1
    `, [limit, providerMode ?? null, product ?? null]);
    return result.rows;
  }

  async markReconciliation(id: string, outcome: { status: "RECONCILED" | "OPERATOR_REQUIRED" | "FAILED"; note: string; providerObjectId?: string; }): Promise<void> {
    const state = outcome.status === "OPERATOR_REQUIRED" ? "RECONCILIATION_REQUIRED" : outcome.status === "RECONCILED" ? "SUCCEEDED" : "AMBIGUOUS";
    await this.pool.query(`
      UPDATE billing_provider_operations SET state=$2::"BillingProviderOperationState",
        "reconciliationStatus"=$3,"reconciliationNote"=$4,"providerObjectId"=COALESCE($5,"providerObjectId"),"updatedAt"=now()
      WHERE id=$1 AND state IN ('AMBIGUOUS','RECONCILIATION_REQUIRED')
    `, [id, state, outcome.status, outcome.note.slice(0, 300), outcome.providerObjectId ?? null]);
  }
}
