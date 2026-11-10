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
