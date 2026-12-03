import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import { pool } from "@/lib/prisma.mts";
import type { TrialEnrollmentInput, TrialEnrollmentRepository } from "../services/trial-enrollment.service.mts";

export class PostgresTrialEnrollmentRepository implements TrialEnrollmentRepository {
  constructor(private readonly database: Pool = pool) {}

  async enrollTrial(input: TrialEnrollmentInput & { catalog: { code: string; version: number; policyVersion: string; trialDecisionRef: string; entitlementDecisionRef: string; catalogDecisionRef: string; decouplingDecisionRef: string; durationDays: number; perOrganizationLimit: number } }) {
    const client = await this.database.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext('bidmi_core_trial'))", [input.organizationId]);
      const actor = input.actorType === "PLATFORM"
        ? await client.query(`SELECT id FROM users WHERE id=$1 AND "organizationId" IS NULL AND role='PLATFORM_SUPER_ADMIN' AND "isActive"=true`, [input.actorUserId])
        : await client.query(`SELECT id FROM users WHERE id=$1 AND "organizationId"=$2 AND role='BUYER' AND "buyerPermission"='PROCUREMENT_ADMIN' AND "isActive"=true`, [input.actorUserId, input.organizationId]);
      if (!actor.rowCount) throw new Error("An active organization billing administrator is required");

      const prior = await client.query<{ id: string; planCode: string; trialEndsAt: Date | null }>(`
        SELECT s.id,p.code AS "planCode",s."trialEndsAt"
        FROM organization_subscriptions s JOIN trial_catalog_entries tc ON tc.id=s."trialCatalogEntryId" JOIN plans p ON p.id=tc."planId"
        WHERE s."organizationId"=$1 AND s."idempotencyKey"=$2 LIMIT 1
      `, [input.organizationId, input.idempotencyKey]);
      if (prior.rowCount) {
        const row = prior.rows[0]!;
        if (row.planCode !== input.planCode || !row.trialEndsAt) throw new Error("Idempotency key was already used for a different operation");
        await client.query("COMMIT");
        return { subscriptionId: row.id, trialEndsAt: row.trialEndsAt, replayed: true };
      }

      const organizationRows = await client.query<{ id: string; planId: string }>(`
        SELECT o.id,o."planId" FROM organizations o JOIN plans current ON current.id=o."planId"
        WHERE o.id=$1 AND o.status='ACTIVE' AND o."deletedAt" IS NULL AND o."billingEnforced"=true
          AND current.code='ONBOARDING_PENDING' AND current."isInternal"=true
          AND NOT EXISTS (SELECT 1 FROM iravya_procurement_subscriptions legacy WHERE legacy."organizationId"=o.id)
          AND EXISTS (SELECT 1 FROM customer_registrations cr WHERE cr."organizationSlug"=o.slug AND cr."verifiedAt" IS NOT NULL AND cr."consumedAt" IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM organization_subscriptions prior WHERE prior."organizationId"=o.id)
          AND NOT EXISTS (SELECT 1 FROM payment_transactions payment WHERE payment."organizationId"=o.id)
        FOR UPDATE OF o
      `, [input.organizationId]);
      const organization = organizationRows.rows[0];
      if (!organization) throw new Error("Trial is available only for a newly registered organization awaiting plan selection");

      const catalogRows = await client.query<{ planId: string; catalogId: string }>(`
        SELECT p.id AS "planId",tc.id AS "catalogId" FROM plans p JOIN trial_catalog_entries tc ON tc."planId"=p.id
        WHERE p.code=$1 AND p."isInternal"=false AND p."isActive"=true AND p."publicationStatus"='PUBLIC'
          AND p."trialDurationDays"=$2 AND tc.code=$3 AND tc.version=$4 AND tc."policyVersion"=$5
          AND tc."trialDecisionRef"=$6 AND tc."entitlementDecisionRef"=$7 AND tc."catalogDecisionRef"=$8
          AND tc."decouplingDecisionRef"=$9 AND tc."durationDays"=$2 AND tc."perOrganizationLimit"=$10
          AND tc."paymentMethodRequired"=false AND tc."postExpiryBehavior"='SUSPEND' AND tc.enabled=true
          AND tc."effectiveFrom"<=now() AND (tc."effectiveUntil" IS NULL OR tc."effectiveUntil">now())
        LIMIT 1 FOR KEY SHARE OF p,tc
      `, [input.planCode, input.catalog.durationDays, input.catalog.code, input.catalog.version, input.catalog.policyVersion,
        input.catalog.trialDecisionRef, input.catalog.entitlementDecisionRef, input.catalog.catalogDecisionRef,
        input.catalog.decouplingDecisionRef, input.catalog.perOrganizationLimit]);
      const catalog = catalogRows.rows[0];
      if (!catalog) throw new Error("No matching approved non-chargeable trial catalog entry is available");
      const billingCustomer = await client.query<{ id: string }>(`SELECT id FROM billing_customers WHERE "organizationId"=$1 FOR KEY SHARE`, [input.organizationId]);
      if (!billingCustomer.rowCount) throw new Error("Organization billing profile is unavailable");
      const subscriptionId = randomUUID();
      const inserted = await client.query<{ trialEndsAt: Date }>(`
        INSERT INTO organization_subscriptions (id,"organizationId","billingCustomerId","planPriceId","trialCatalogEntryId","idempotencyKey",status,version,"currentPeriodStart","currentPeriodEnd","trialEndsAt","updatedAt")
        VALUES ($1,$2,$3,NULL,$4,$5,'TRIALING',1,now(),now() + make_interval(days => $6),now() + make_interval(days => $6),now())
        RETURNING "trialEndsAt" AS "trialEndsAt"
      `, [subscriptionId, input.organizationId, billingCustomer.rows[0]!.id, catalog.catalogId, input.idempotencyKey, input.catalog.durationDays]);
      const trialEndsAt = inserted.rows[0]!.trialEndsAt;
      const assigned = await client.query(`UPDATE organizations SET "planId"=$2,"updatedAt"=now() WHERE id=$1 AND "planId"=$3 AND "billingEnforced"=true`, [input.organizationId, catalog.planId, organization.planId]);
      if (assigned.rowCount !== 1) throw new Error("Organization plan changed during trial enrollment");
      const enrollmentSource = input.actorType === "PLATFORM" ? "PLATFORM_ADMIN_TRIAL_RECOVERY" : "BUYER_TRIAL_ENROLLMENT";
      const enrollmentReason = input.actorType === "PLATFORM" ? input.recoveryReason!.trim() : "Approved free trial enrollment";
      const auditDetails = { planCode: input.planCode, durationDays: input.catalog.durationDays, trialCatalogCode: input.catalog.code, trialCatalogVersion: input.catalog.version, policyVersion: input.catalog.policyVersion, trialDecisionRef: input.catalog.trialDecisionRef, entitlementDecisionRef: input.catalog.entitlementDecisionRef, catalogDecisionRef: input.catalog.catalogDecisionRef, decouplingDecisionRef: input.catalog.decouplingDecisionRef, trialEndsAt: trialEndsAt.toISOString(), source: enrollmentSource, ...(input.actorType === "PLATFORM" ? { recoveryReason: enrollmentReason } : {}) };
      await client.query(`INSERT INTO subscription_history (id,"subscriptionId","idempotencyKey","toStatus",source,reason,metadata,"occurredAt") VALUES ($1,$2,$3,'TRIALING',$4,$5,$6::jsonb,now())`, [randomUUID(), subscriptionId, `trial-start:${subscriptionId}`, enrollmentSource, enrollmentReason, JSON.stringify(auditDetails)]);
      await client.query(`INSERT INTO billing_audit_logs (id,"organizationId","actorUserId",action,"entityType","entityId",details,"occurredAt") VALUES ($1,$2,$3,$4,'OrganizationSubscription',$5,$6::jsonb,now())`, [randomUUID(), input.organizationId, input.actorUserId, input.actorType === "PLATFORM" ? "PLATFORM_ADMIN_TRIAL_RECOVERY" : "CORE_TRIAL_ENROLLED", subscriptionId, JSON.stringify(auditDetails)]);
      // Count signup-enrolled and manually enrolled trials alike. A historical
      // trial must still consume the organization's one-trial allowance after
      // its subscription expires.
      const used = await client.query(`SELECT count(*)::int AS count FROM organization_subscriptions s WHERE s."organizationId"=$1 AND s."trialEndsAt" IS NOT NULL`, [input.organizationId]);
      if (used.rows[0].count > input.catalog.perOrganizationLimit) throw new Error("Organization has reached the approved trial limit");
      await client.query("COMMIT");
      return { subscriptionId, trialEndsAt, replayed: false };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }
}
