import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { pool } from "@/lib/prisma.mts";
import type { EntitlementActivationInput, EntitlementActivationRepository } from "../services/entitlement-activation-bridge.service.mts";

export class PostgresEntitlementActivationRepository implements EntitlementActivationRepository {
  constructor(private readonly database: Pool = pool) {}

  async applyVerifiedActivation(input: EntitlementActivationInput) {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      const organizationRows = await client.query<{ id: string; planId: string }>(`
        SELECT id,"planId" FROM organizations WHERE id=$1 AND status='ACTIVE' AND "deletedAt" IS NULL FOR UPDATE
      `, [input.organizationId]);
      const organization = organizationRows.rows[0];
      if (!organization) throw new Error("Active organization was not found");
      const actor = await client.query(`
        SELECT id FROM users WHERE id=$1 AND "organizationId"=$2 AND role='BUYER' AND "buyerPermission"='PROCUREMENT_ADMIN' AND "isActive"=true
      `, [input.actorUserId, input.organizationId]);
      if (!actor.rowCount) throw new Error("An active billing administrator in this organization is required");
      const prior = await client.query<{ details: { previousPlanId?: string; newPlanId?: string } }>(`
        SELECT details FROM billing_audit_logs
        WHERE "organizationId"=$1 AND action='CORE_ENTITLEMENT_ACTIVATED'
          AND details->>'idempotencyKey'=$2 LIMIT 1
      `, [input.organizationId, input.idempotencyKey]);
      if (prior.rowCount) {
        const details = prior.rows[0]!.details;
        await client.query("COMMIT");
        return { previousPlanId: details.previousPlanId ?? organization.planId, newPlanId: details.newPlanId ?? organization.planId, replayed: true };
      }
      const evidence = await client.query<{ targetPlanId: string }>(`
        SELECT pp."planId" AS "targetPlanId"
        FROM organization_subscriptions s
        JOIN plan_prices pp ON pp.id=s."planPriceId"
        JOIN plans p ON p.id=pp."planId" AND p."isActive"=true AND p."isInternal"=false
        JOIN payment_transactions pt ON pt."subscriptionId"=s.id AND pt."organizationId"=s."organizationId"
        WHERE s.id=$1 AND s."organizationId"=$2 AND s.status='ACTIVE'
          AND s."currentPeriodEnd">now()
          AND pp."isApproved"=true AND pp."amountMinor"=pt."amountMinor" AND pp.currency=pt.currency
          AND pp."effectiveFrom" IS NOT NULL AND pp."effectiveFrom"<=s."createdAt"
          AND (pp."effectiveUntil" IS NULL OR pp."effectiveUntil">s."createdAt")
          AND pt.id=$3 AND pt.status='SUCCEEDED' AND pt."razorpayPaymentId" IS NOT NULL
        FOR UPDATE OF s,pt
      `, [input.subscriptionId, input.organizationId, input.paymentTransactionId]);
      const target = evidence.rows[0];
      if (!target) throw new Error("Effective subscription and trusted captured payment evidence are required");
      // End the free entitlement only after captured paid access is proven.
      await client.query(`
        WITH converted AS (
          UPDATE organization_subscriptions SET status='EXPIRED',version=version+1,"updatedAt"=now()
          WHERE "organizationId"=$1 AND status='TRIALING' RETURNING id
        )
        INSERT INTO subscription_history (id,"subscriptionId","idempotencyKey","fromStatus","toStatus",source,reason,"occurredAt")
        SELECT gen_random_uuid()::text,id,'paid-conversion:'||$2,'TRIALING','EXPIRED','SYSTEM',
          'Converted after verified paid activation',now() FROM converted
      `, [input.organizationId, input.subscriptionId]);
      if (organization.planId === target.targetPlanId) {
        await client.query("COMMIT");
        return { previousPlanId: organization.planId, newPlanId: target.targetPlanId, replayed: true };
      }
      if (organization.planId !== input.expectedCurrentPlanId) throw new Error("Organization plan changed since entitlement activation was reviewed");
      const updated = await client.query<{ planId: string }>(`
        UPDATE organizations SET "planId"=$2,"updatedAt"=now()
        WHERE id=$1 AND "planId"=$3 AND status='ACTIVE' AND "deletedAt" IS NULL
        RETURNING "planId"
      `, [input.organizationId, target.targetPlanId, input.expectedCurrentPlanId]);
      if (!updated.rowCount) throw new Error("Organization plan assignment conflicted with another update");
      const details = {
        idempotencyKey: input.idempotencyKey,
        previousPlanId: organization.planId,
        newPlanId: target.targetPlanId,
        subscriptionId: input.subscriptionId,
        paymentTransactionId: input.paymentTransactionId,
        source: input.source,
        reason: input.reason,
        approvalRef: input.approvalRef,
      };
      await client.query(`
        INSERT INTO billing_audit_logs (id,"organizationId","actorUserId",action,"entityType","entityId",details,"occurredAt")
        VALUES ($1,$2,$3,'CORE_ENTITLEMENT_ACTIVATED','Organization',$2,$4::jsonb,now())
      `, [randomUUID(), input.organizationId, input.actorUserId, JSON.stringify(details)]);
      await client.query("COMMIT");
      return { previousPlanId: organization.planId, newPlanId: updated.rows[0]!.planId, replayed: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
}
