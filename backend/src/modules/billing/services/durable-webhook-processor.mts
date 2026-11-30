import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { BillingWebhookProcessor } from "../ports/billing-ports.mts";

export interface DurableBillingWebhookEvent {
  id: string;
  providerEventId: string;
  eventType: string;
  rawBodySha256: string;
  payload: Record<string, unknown>;
  providerCreatedAt: Date | null;
  attemptCount: number;
  leaseToken: string;
}

export class BillingWebhookQuarantineError extends Error {
  constructor(readonly diagnosticsCode: string) {
    super("Billing webhook requires operator reconciliation");
    this.name = "BillingWebhookQuarantineError";
  }
}

export class BillingWebhookReplayError extends Error {
  constructor(readonly code: string, readonly statusCode = 409) {
    super(code);
    this.name = "BillingWebhookReplayError";
  }
}

export interface PreparedBillingWebhookDecision {
  kind: "apply" | "quarantine";
  diagnosticsCode?: string;
  /** Must perform database writes only; external provider reads belong in prepare(). */
  apply?: (client: PoolClient) => Promise<void>;
}

export interface BillingWebhookEventHandler {
  prepare(event: DurableBillingWebhookEvent): Promise<PreparedBillingWebhookDecision>;
}

export class PostgresBillingWebhookProcessor implements BillingWebhookProcessor {
  constructor(private readonly pool: Pool) {}

  /** Requeues only an attributable historical upgrade cancellation; processing remains worker-owned. */
  async requeueHistoricalSourceCancellation(input: { eventId: string; actorUserId: string; reason: string }) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const selected = await client.query<{
        id: string; organizationId: string | null; status: string; eventType: string; diagnosticsCode: string | null;
        providerEventId: string; attemptCount: number; payload: Record<string, any>;
      }>(`SELECT id,status::text AS status,"eventType",COALESCE("diagnosticsCode","lastErrorCode") AS "diagnosticsCode",
          "providerEventId","attemptCount",payload
        FROM billing_webhook_events WHERE id=$1 FOR UPDATE`, [input.eventId]);
      const event = selected.rows[0];
      if (!event) throw new BillingWebhookReplayError("WEBHOOK_EVENT_NOT_FOUND", 404);
      const providerSubscriptionId = event.payload?.payload?.subscription?.entity?.id ?? event.payload?.subscription?.entity?.id;
      if (event.status !== "QUARANTINED" || event.eventType !== "subscription.cancelled" ||
          event.diagnosticsCode !== "INTERNAL_SUBSCRIPTION_NOT_FOUND" || typeof providerSubscriptionId !== "string" ||
          !/^sub_[A-Za-z0-9]+$/.test(providerSubscriptionId)) {
        throw new BillingWebhookReplayError("WEBHOOK_EVENT_NOT_ELIGIBLE_FOR_HISTORICAL_REPLAY");
      }
      if (event.attemptCount >= 8) throw new BillingWebhookReplayError("WEBHOOK_RETRY_LIMIT_REACHED", 422);
      const attribution = await client.query<{ organizationId: string; operationId: string }>(`SELECT o."organizationId",o.id AS "operationId"
        FROM billing_upgrade_synthetic_operations o
        JOIN billing_upgrade_synthetic_provider_steps step ON step."operationId"=o.id AND step."organizationId"=o."organizationId"
          AND step.step='SOURCE_CANCELLATION' AND step.request->>'sourceProviderSubscriptionId'=$1
        WHERE o.status='COMPLETED' AND o."executionClass" IN ('RAZORPAY_ADAPTER_MOCK','RAZORPAY_TEST_MODE')
        LIMIT 2`, [providerSubscriptionId]);
      if (attribution.rowCount !== 1) throw new BillingWebhookReplayError("HISTORICAL_UPGRADE_ATTRIBUTION_NOT_UNIQUE");
      const owner = attribution.rows[0]!;
      const updated = await client.query(`UPDATE billing_webhook_events SET status='RECEIVED',"diagnosticsCode"=NULL,"lastErrorCode"=NULL,
          "nextAttemptAt"=NULL,"leaseToken"=NULL,"leaseExpiresAt"=NULL,"updatedAt"=now()
        WHERE id=$1 AND status='QUARANTINED' AND "attemptCount"=$2`, [event.id,event.attemptCount]);
      if (updated.rowCount !== 1) throw new BillingWebhookReplayError("WEBHOOK_EVENT_CHANGED_CONCURRENTLY");
      await client.query(`INSERT INTO billing_audit_logs (id,"organizationId","actorUserId",action,"entityType","entityId",details,"occurredAt")
        VALUES ($1,$2,$3,'PLATFORM_BILLING_WEBHOOK_REQUEUED','BillingWebhookEvent',$4,$5::jsonb,now())`,
      [randomUUID(),owner.organizationId,input.actorUserId,event.id,JSON.stringify({ providerEventId:event.providerEventId,
        providerSubscriptionId, operationId:owner.operationId, priorDiagnostic:event.diagnosticsCode, reason:input.reason.trim() })]);
      await client.query("COMMIT");
      return { eventId:event.id,providerEventId:event.providerEventId,operationId:owner.operationId,status:"RECEIVED" as const };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally { client.release(); }
  }

  async enqueueVerifiedEvent(input: {
    providerEventId: string;
    eventType: string;
    rawBodySha256: string;
    payload: Record<string, unknown>;
    quarantineCode?: string;
  }): Promise<"accepted" | "duplicate"> {
    const createdSeconds = input.payload.created_at;
    const candidateCreatedAt = typeof createdSeconds === "number" && Number.isSafeInteger(createdSeconds)
      ? new Date(createdSeconds * 1000)
      : null;
    const providerCreatedAt = candidateCreatedAt && Number.isFinite(candidateCreatedAt.getTime()) ? candidateCreatedAt : null;
    const result = await this.pool.query(`
      INSERT INTO billing_webhook_events
        (id,"providerEventId","eventType","rawBodySha256",payload,status,"attemptCount","lastErrorCode","diagnosticsCode","receivedAt","providerCreatedAt","updatedAt")
      VALUES ($1,$2,$3,$4,$5::jsonb,CASE WHEN $7::text IS NULL THEN 'RECEIVED'::"BillingWebhookStatus" ELSE 'QUARANTINED'::"BillingWebhookStatus" END,0,$7,$7,now(),$6,now())
      ON CONFLICT ("providerEventId") DO NOTHING
      RETURNING id
    `, [randomUUID(), input.providerEventId, input.eventType, input.rawBodySha256, JSON.stringify(input.payload), providerCreatedAt, input.quarantineCode ?? null]);
    return result.rowCount === 1 ? "accepted" : "duplicate";
  }

  async claim(limit = 25, leaseSeconds = 60, maxAttempts = 8, providerEventIds?: string[]): Promise<DurableBillingWebhookEvent[]> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("limit must be between 1 and 100");
    if (!Number.isInteger(leaseSeconds) || leaseSeconds < 5 || leaseSeconds > 900) throw new RangeError("leaseSeconds must be between 5 and 900");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await client.query<DurableBillingWebhookEvent>(`
        WITH candidates AS (
          SELECT id FROM billing_webhook_events
          WHERE "attemptCount" < $3
            AND ($4::text[] IS NULL OR "providerEventId" = ANY($4::text[]))
            AND ("nextAttemptAt" IS NULL OR "nextAttemptAt" <= now())
            AND (status IN ('RECEIVED','FAILED') OR (status='PROCESSING' AND "leaseExpiresAt" <= now()))
          ORDER BY "receivedAt" ASC
          FOR UPDATE SKIP LOCKED
          LIMIT $1
        )
        UPDATE billing_webhook_events e
        SET status='PROCESSING', "attemptCount"=e."attemptCount"+1,
            "lastAttemptAt"=now(), "leaseToken"=gen_random_uuid()::text,
            "leaseExpiresAt"=now()+make_interval(secs=>$2), "updatedAt"=now()
        FROM candidates c WHERE e.id=c.id
        RETURNING e.id,e."providerEventId",e."eventType",e."rawBodySha256",e.payload,e."providerCreatedAt",
                  e."attemptCount",e."leaseToken"
      `, [limit, leaseSeconds, maxAttempts, providerEventIds?.length ? providerEventIds : null]);
      await client.query("COMMIT");
      return result.rows;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async processBatch(handler: BillingWebhookEventHandler, options: { limit?: number; leaseSeconds?: number; maxAttempts?: number; providerEventIds?: string[] } = {}) {
    const maxAttempts = options.maxAttempts ?? 8;
    const events = await this.claim(options.limit ?? 25, options.leaseSeconds ?? 60, maxAttempts, options.providerEventIds);
    let processed = 0;
    let quarantined = 0;
    let retried = 0;
    for (const event of events) {
      let decision: PreparedBillingWebhookDecision;
      try {
        decision = await handler.prepare(event);
      } catch (error) {
        const terminal = error instanceof BillingWebhookQuarantineError;
        const code = terminal ? error.diagnosticsCode : this.safeFailureCode(error);
        const status = terminal || event.attemptCount >= maxAttempts ? "QUARANTINED" : "FAILED";
        const delaySeconds = Math.min(3600, 15 * 2 ** Math.min(event.attemptCount - 1, 8));
        await this.pool.query(`
          UPDATE billing_webhook_events SET status=$3::"BillingWebhookStatus",
            "lastErrorCode"=$4,"diagnosticsCode"=$4,"nextAttemptAt"=CASE WHEN $3='FAILED' THEN now()+make_interval(secs=>$5) ELSE NULL END,
            "leaseToken"=NULL,"leaseExpiresAt"=NULL,"updatedAt"=now()
          WHERE id=$1 AND status='PROCESSING' AND "leaseToken"=$2
        `, [event.id, event.leaseToken, status, code, delaySeconds]);
        if (status === "QUARANTINED") quarantined += 1;
        else retried += 1;
        continue;
      }

      const client = await this.pool.connect();
      try {
        await client.query("BEGIN");
        const lease = await client.query(`SELECT id FROM billing_webhook_events WHERE id=$1 AND status='PROCESSING' AND "leaseToken"=$2 AND "leaseExpiresAt">now() FOR UPDATE`, [event.id, event.leaseToken]);
        if (!lease.rowCount) {
          await client.query("ROLLBACK");
          continue;
        }
        if (decision.kind === "quarantine") {
          await client.query(`UPDATE billing_webhook_events SET status='QUARANTINED',"diagnosticsCode"=$3,"lastErrorCode"=$3,"leaseToken"=NULL,"leaseExpiresAt"=NULL,"updatedAt"=now() WHERE id=$1 AND "leaseToken"=$2`, [event.id, event.leaseToken, this.safeCode(decision.diagnosticsCode)]);
          quarantined += 1;
        } else {
          if (!decision.apply) throw new Error("Handler omitted transactional apply step");
          await decision.apply(client);
          await client.query(`UPDATE billing_webhook_events SET status='PROCESSED',"processedAt"=now(),"lastErrorCode"=NULL,"diagnosticsCode"=NULL,"nextAttemptAt"=NULL,"leaseToken"=NULL,"leaseExpiresAt"=NULL,"updatedAt"=now() WHERE id=$1 AND "leaseToken"=$2`, [event.id, event.leaseToken]);
          processed += 1;
        }
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        const terminal = error instanceof BillingWebhookQuarantineError;
        const code = terminal ? error.diagnosticsCode : this.safeFailureCode(error);
        const status = terminal || event.attemptCount >= maxAttempts ? "QUARANTINED" : "FAILED";
        const delaySeconds = Math.min(3600, 15 * 2 ** Math.min(event.attemptCount - 1, 8));
        await this.pool.query(`
          UPDATE billing_webhook_events SET status=$3::"BillingWebhookStatus",
            "lastErrorCode"=$4,"diagnosticsCode"=$4,"nextAttemptAt"=CASE WHEN $3='FAILED' THEN now()+make_interval(secs=>$5) ELSE NULL END,
            "leaseToken"=NULL,"leaseExpiresAt"=NULL,"updatedAt"=now()
          WHERE id=$1 AND status='PROCESSING' AND "leaseToken"=$2
        `, [event.id, event.leaseToken, status, code, delaySeconds]);
        if (status === "QUARANTINED") quarantined += 1;
        else retried += 1;
      } finally {
        client.release();
      }
    }
    return { claimed: events.length, processed, quarantined, retried };
  }

  private safeFailureCode(error: unknown): string {
    if (error instanceof BillingWebhookQuarantineError) return this.safeCode(error.diagnosticsCode);
    return "PROCESSING_FAILURE";
  }

  private safeCode(code?: string): string {
    return code && /^[A-Z0-9_]{1,80}$/.test(code) ? code : "UNSAFE_OR_MISSING_DIAGNOSTIC";
  }
}
