import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { pool } from "@/lib/prisma.mts";
import { canTransitionSubscription, type BillingSubscriptionStatus } from "../domain/subscription-state.mts";
import type { CancellationTarget, SubscriptionCancellationRepository } from "../services/subscription-cancellation.service.mts";

export class PostgresSubscriptionCancellationRepository implements SubscriptionCancellationRepository {
  constructor(private readonly database: Pool = pool) {}

  async find(organizationId: string, subscriptionId?: string): Promise<CancellationTarget | null> {
    const result = await this.database.query<CancellationTarget>(`
      SELECT id,"organizationId",status,version,"razorpaySubscriptionId","currentPeriodEnd","cancelAtPeriodEnd","providerStatus"
      FROM organization_subscriptions
      WHERE "organizationId"=$1 ${subscriptionId ? 'AND id=$2' : "AND status IN ('TRIALING','PENDING_AUTHORIZATION','ACTIVE','PAST_DUE','SCHEDULED_CANCELLATION')"}
      ORDER BY "createdAt" DESC LIMIT 1
    `, subscriptionId ? [organizationId, subscriptionId] : [organizationId]);
    return result.rows[0] ?? null;
  }

  async applyVerified(input: {
    target: CancellationTarget;
    status: "SCHEDULED_CANCELLATION" | "CANCELED";
    effectiveAt: Date | null;
    operationId: string;
    idempotencyKey: string;
    approvalRef: string;
    source?: "CUSTOMER_REQUEST" | "PLATFORM_ADMIN_OVERRIDE";
    reason?: string;
  }): Promise<{ status: BillingSubscriptionStatus; effectiveAt: Date | null; replayed: boolean }> {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      const rows = await client.query<CancellationTarget>(`
        SELECT id,"organizationId",status,version,"razorpaySubscriptionId","currentPeriodEnd","cancelAtPeriodEnd"
        FROM organization_subscriptions WHERE "organizationId"=$1 AND id=$2 FOR UPDATE
      `, [input.target.organizationId, input.target.id]);
      const current = rows.rows[0];
      if (!current) throw new Error("Core subscription was not found for this organization");
      const replay = await client.query(`
        SELECT id FROM subscription_history WHERE "subscriptionId"=$1 AND "idempotencyKey"=$2 LIMIT 1
      `, [current.id, input.idempotencyKey]);
      if (replay.rowCount) {
        await client.query("COMMIT");
        return { status: current.status, effectiveAt: current.currentPeriodEnd, replayed: true };
      }
      if (current.version !== input.target.version) {
        if (current.status === input.status && (input.status !== "SCHEDULED_CANCELLATION" || current.cancelAtPeriodEnd)) {
          await client.query("COMMIT");
          return { status: current.status, effectiveAt: current.currentPeriodEnd, replayed: true };
        }
        throw new Error("Subscription changed concurrently; reload before cancellation");
      }
      if (!canTransitionSubscription(current.status, input.status)) throw new Error(`Cannot apply cancellation from ${current.status}`);
      const updated = await client.query<{ status: BillingSubscriptionStatus }>(`
        UPDATE organization_subscriptions
        SET status=$3::"BillingSubscriptionStatus", "cancelAtPeriodEnd"=$4,
          "currentPeriodEnd"=COALESCE("currentPeriodEnd",$6),
          version=version+1,"updatedAt"=now()
        WHERE "organizationId"=$1 AND id=$2 AND version=$5
        RETURNING status
      `, [current.organizationId, current.id, input.status, input.status === "SCHEDULED_CANCELLATION", current.version, input.effectiveAt]);
      if (!updated.rowCount) throw new Error("Subscription changed concurrently; reload before cancellation");
      await client.query(`
        INSERT INTO subscription_history (id,"subscriptionId","idempotencyKey","fromStatus","toStatus",source,reason,metadata,"occurredAt")
        VALUES ($1,$2,$3,$4::"BillingSubscriptionStatus",$5::"BillingSubscriptionStatus",$6,$7,$8::jsonb,now())
      `, [randomUUID(), current.id, input.idempotencyKey, current.status, input.status,
        input.source ?? "CUSTOMER_REQUEST",
        input.reason?.trim() || (input.status === "SCHEDULED_CANCELLATION" ? "Provider confirmed cancellation at period end" : "Provider confirmed immediate cancellation"),
        JSON.stringify({ providerOperationId: input.operationId, effectiveAt: input.effectiveAt?.toISOString() ?? null, approvalRef: input.approvalRef, source: input.source ?? "CUSTOMER_REQUEST" })]);
      await client.query(`
        INSERT INTO billing_audit_logs (id,"organizationId",action,"entityType","entityId",details,"occurredAt")
        VALUES ($1,$2,'CORE_CANCELLATION_CONFIRMED','OrganizationSubscription',$3,$4::jsonb,now())
      `, [randomUUID(), current.organizationId, current.id,
        JSON.stringify({ providerOperationId: input.operationId, fromStatus: current.status, toStatus: input.status, effectiveAt: input.effectiveAt?.toISOString() ?? null, approvalRef: input.approvalRef, source: input.source ?? "CUSTOMER_REQUEST", reason: input.reason?.trim() || null })]);
      await client.query("COMMIT");
      return { status: updated.rows[0]!.status, effectiveAt: input.effectiveAt, replayed: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
