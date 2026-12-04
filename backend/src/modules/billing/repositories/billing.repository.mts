import { randomUUID } from "node:crypto";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import type { CommercialPolicy } from "../domain/commercial-policy.mts";
import { assertCheckoutCommercialPolicyReady } from "../domain/test-sandbox-policy.mts";
import type { BillingSubscriptionStatus, SubscriptionTransitionContext } from "../domain/subscription-state.mts";
import type { SubscriptionLifecycleStore } from "../ports/billing-ports.mts";
import { CoreCheckoutRepositoryConflictError, type CoreCheckoutRepository, type CoreCheckoutTarget } from "../services/core-checkout.service.mts";

const CURRENT_STATUSES: BillingSubscriptionStatus[] = [
  "TRIALING", "PENDING_AUTHORIZATION", "ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION",
];

type SubscriptionRow = {
  id: string;
  organizationId: string;
  status: BillingSubscriptionStatus;
  version: number;
  planPriceId?: string;
  billingCustomerId?: string;
  currentPeriodStart?: Date | null;
  trialEndsAt?: Date | null;
};

export class ActiveSubscriptionExistsError extends CoreCheckoutRepositoryConflictError {
  constructor() {
    super("Organization already has a current core subscription");
    this.name = "ActiveSubscriptionExistsError";
  }
}

export class BillingIdempotencyConflictError extends CoreCheckoutRepositoryConflictError {
  constructor() {
    super("Idempotency key was already used for a different billing operation");
    this.name = "BillingIdempotencyConflictError";
  }
}

export class BillingConcurrencyError extends Error {
  constructor() {
    super("Subscription changed concurrently; reload and retry");
    this.name = "BillingConcurrencyError";
  }
}

/**
 * PostgreSQL persistence for the lifecycle boundary. Every read includes the
 * tenant ID even though this module uses the intentionally unscoped client.
 * It changes billing rows only; Organization.planId and all entitlements remain
 * untouched until a separately approved entitlement adapter is implemented.
 */
export class PrismaBillingRepository implements SubscriptionLifecycleStore, CoreCheckoutRepository {
  async resolveCheckoutTarget(input: {
    organizationId: string;
    planCode: string;
    interval: "MONTH" | "YEAR";
    policy: CommercialPolicy;
  }): Promise<CoreCheckoutTarget | null> {
    const approvedPrice = input.policy.prices.find((price) =>
      price.approved && price.approvalRef && price.planCode === input.planCode && price.interval === input.interval,
    );
    if (!approvedPrice) return null;
    // Razorpay assigns the customer_id after subscription authorization. The local
    // billing row is reserved here so the authorized webhook can map that ID later.
    await prisma.$executeRaw`
      INSERT INTO "billing_customers" ("id","organizationId","updatedAt")
      SELECT ${randomUUID()},o."id",CURRENT_TIMESTAMP FROM "organizations" o
      WHERE o."id"=${input.organizationId} AND o."status"='ACTIVE' AND o."deletedAt" IS NULL
      ON CONFLICT ("organizationId") DO NOTHING
    `;
    const rows = await prisma.$queryRaw<Array<CoreCheckoutTarget>>`
      SELECT pp."id" AS "planPriceId",pp."razorpayPlanId",bc."id" AS "billingCustomerId"
      FROM "organizations" o
      INNER JOIN "plans" p ON p."code"=${input.planCode} AND p."isActive"=true AND p."isInternal"=false
      INNER JOIN "plan_prices" pp ON pp."planId"=p."id"
        AND pp."interval"=${input.interval}::"BillingInterval"
        AND pp."isApproved"=true
        AND pp."currency"=${approvedPrice.currency}
        AND pp."amountMinor"=${approvedPrice.amountMinor}
        AND pp."razorpayPlanId"=${approvedPrice.razorpayPlanId}
        AND pp."effectiveFrom"<=CURRENT_TIMESTAMP
        AND (pp."effectiveUntil" IS NULL OR pp."effectiveUntil">CURRENT_TIMESTAMP)
      INNER JOIN "billing_customers" bc ON bc."organizationId"=o."id"
      WHERE o."id"=${input.organizationId} AND o."status"='ACTIVE' AND o."deletedAt" IS NULL
      LIMIT 1
    `;
    return rows[0] ?? null;
  }

  async attachProviderSubscription(input: {
    organizationId: string;
    subscriptionId: string;
    providerSubscriptionId: string;
  }): Promise<void> {
    const updated = await prisma.$executeRaw`
      UPDATE "organization_subscriptions"
      SET "razorpaySubscriptionId"=${input.providerSubscriptionId},"updatedAt"=CURRENT_TIMESTAMP
      WHERE "organizationId"=${input.organizationId} AND "id"=${input.subscriptionId}
        AND ("razorpaySubscriptionId" IS NULL OR "razorpaySubscriptionId"=${input.providerSubscriptionId})
    `;
    if (updated === 1) return;
    const existing = await prisma.$queryRaw<Array<{ razorpaySubscriptionId: string | null }>>`
      SELECT "razorpaySubscriptionId" FROM "organization_subscriptions"
      WHERE "organizationId"=${input.organizationId} AND "id"=${input.subscriptionId} LIMIT 1
    `;
    if (existing[0]?.razorpaySubscriptionId === input.providerSubscriptionId) return;
    throw new Error("Provider subscription reference could not be attached to the pending Core subscription");
  }

  async createPendingSubscription(input: {
    organizationId: string;
    actorUserId: string;
    billingCustomerId: string;
    planPriceId: string;
    idempotencyKey: string;
    commercialPolicy: CommercialPolicy;
    localTestSandbox?: boolean;
  }): Promise<{ id: string; status: BillingSubscriptionStatus; version: number; replayed: boolean }> {
    this.validateIdempotencyKey(input.idempotencyKey);

    return prisma.$transaction(async (tx) => {
      // Serialize concurrent creates per organization. The partial unique index
      // remains the database-level final guard if callers bypass this method.
      // Prisma's adapter cannot deserialize PostgreSQL's void return type.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${input.organizationId}), hashtext('bidmi_core_subscription'))::text AS locked`;

      const organization = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "organizations"
        WHERE "id"=${input.organizationId} AND "status"='ACTIVE' AND "deletedAt" IS NULL
        FOR KEY SHARE
      `;
      if (!organization[0]) throw new Error("Active organization not found for billing checkout");

      const prior = await tx.$queryRaw<SubscriptionRow[]>`
        SELECT "id", "organizationId", "status", "version", "planPriceId", "billingCustomerId"
        FROM "organization_subscriptions"
        WHERE "organizationId" = ${input.organizationId} AND "idempotencyKey" = ${input.idempotencyKey}
        LIMIT 1
      `;
      if (prior[0]) {
        if (prior[0].planPriceId !== input.planPriceId || prior[0].billingCustomerId !== input.billingCustomerId) {
          throw new BillingIdempotencyConflictError();
        }
        return { id: prior[0].id, status: prior[0].status, version: prior[0].version, replayed: true };
      }
      assertCheckoutCommercialPolicyReady(input.commercialPolicy, input.localTestSandbox === true);

      const customer = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "billing_customers"
        WHERE "id" = ${input.billingCustomerId} AND "organizationId" = ${input.organizationId}
        FOR KEY SHARE
      `;
      if (!customer[0]) throw new Error("Billing customer does not belong to this organization");

      const priceRows = await tx.$queryRaw<Array<{
        id: string;
        planCode: string;
        interval: "MONTH" | "YEAR";
        currency: string;
        amountMinor: number | null;
        razorpayPlanId: string | null;
      }>>`
        SELECT pp."id", p."code" AS "planCode", pp."interval"::text AS "interval",
          pp."currency", pp."amountMinor", pp."razorpayPlanId"
        FROM "plan_prices" pp
        INNER JOIN "plans" p ON p."id" = pp."planId" AND p."isActive"=true AND p."isInternal"=false
        WHERE pp."id" = ${input.planPriceId}
          AND pp."isApproved" = true
          AND pp."amountMinor" IS NOT NULL
          AND pp."razorpayPlanId" IS NOT NULL
          AND pp."effectiveFrom" <= CURRENT_TIMESTAMP
          AND (pp."effectiveUntil" IS NULL OR pp."effectiveUntil" > CURRENT_TIMESTAMP)
        FOR KEY SHARE OF pp
      `;
      const price = priceRows[0];
      const approvedPolicyPrice = price && input.commercialPolicy.prices.find((item) =>
        item.approved && item.approvalRef && item.planCode === price.planCode &&
        item.interval === price.interval && item.currency === price.currency &&
        item.amountMinor === price.amountMinor && item.razorpayPlanId === price.razorpayPlanId,
      );
      if (!price || !approvedPolicyPrice) {
        throw new Error("Plan price is not approved, current, and present in the approved commercial policy");
      }

      const current = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "organization_subscriptions"
        WHERE "organizationId" = ${input.organizationId}
          AND "status" IN ('TRIALING', 'PENDING_AUTHORIZATION', 'ACTIVE', 'PAST_DUE', 'SCHEDULED_CANCELLATION')
        LIMIT 1 FOR UPDATE
      `;
      if (current[0]) throw new ActiveSubscriptionExistsError();

      const id = randomUUID();
      const created = await tx.$queryRaw<SubscriptionRow[]>`
        INSERT INTO "organization_subscriptions"
          ("id", "organizationId", "billingCustomerId", "planPriceId", "status", "idempotencyKey", "version", "createdAt", "updatedAt")
        VALUES (${id}, ${input.organizationId}, ${input.billingCustomerId}, ${input.planPriceId},
          'PENDING_AUTHORIZATION', ${input.idempotencyKey}, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        RETURNING "id", "organizationId", "status", "version"
      `;
      await tx.$executeRaw`
        INSERT INTO "subscription_history"
          ("id", "subscriptionId", "idempotencyKey", "fromStatus", "toStatus", "source", "reason", "occurredAt")
        VALUES (${randomUUID()}, ${id}, ${`create:${input.idempotencyKey}`}, NULL,
          'PENDING_AUTHORIZATION', 'SYSTEM', 'Pending provider authorization', CURRENT_TIMESTAMP)
      `;
      await tx.$executeRaw`
        INSERT INTO "billing_audit_logs"
          ("id","organizationId","actorUserId","action","entityType","entityId","details","occurredAt")
        VALUES (${randomUUID()},${input.organizationId},${input.actorUserId},'CORE_CHECKOUT_PENDING',
          'OrganizationSubscription',${id},${JSON.stringify({ planPriceId: input.planPriceId })}::jsonb,CURRENT_TIMESTAMP)
      `;
      const row = created[0];
      if (!row) throw new Error("Subscription creation did not return a row");
      return { id: row.id, status: row.status, version: row.version, replayed: false };
    });
  }

  async findForOrganization(organizationId: string, subscriptionId: string) {
    const rows = await prisma.$queryRaw<SubscriptionRow[]>`
      SELECT "id", "organizationId", "status", "version"
      FROM "organization_subscriptions"
      WHERE "organizationId" = ${organizationId} AND "id" = ${subscriptionId}
      LIMIT 1
    `;
    return rows[0] ?? null;
  }

  async findTransitionReplay(organizationId: string, subscriptionId: string, idempotencyKey: string) {
    const rows = await prisma.$queryRaw<Array<{ status: BillingSubscriptionStatus; version: number }>>`
      SELECT s."status", s."version"
      FROM "subscription_history" h
      INNER JOIN "organization_subscriptions" s ON s."id" = h."subscriptionId"
      WHERE s."organizationId" = ${organizationId}
        AND s."id" = ${subscriptionId}
        AND h."idempotencyKey" = ${idempotencyKey}
      LIMIT 1
    `;
    return rows[0] ?? null;
  }

  async commitTransition(input: {
    organizationId: string;
    subscriptionId: string;
    expectedStatus: BillingSubscriptionStatus;
    expectedVersion: number;
    nextStatus: BillingSubscriptionStatus;
    source: SubscriptionTransitionContext["source"];
    idempotencyKey: string;
    reason?: string;
  }) {
    this.validateIdempotencyKey(input.idempotencyKey);
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<SubscriptionRow[]>`
        SELECT "id", "organizationId", "status", "version", "currentPeriodStart", "trialEndsAt"
        FROM "organization_subscriptions"
        WHERE "organizationId" = ${input.organizationId} AND "id" = ${input.subscriptionId}
        FOR UPDATE
      `;
      const current = rows[0];
      if (!current) throw new Error("Subscription not found");

      const prior = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "subscription_history"
        WHERE "subscriptionId" = ${input.subscriptionId} AND "idempotencyKey" = ${input.idempotencyKey}
        LIMIT 1
      `;
      if (prior[0]) return { status: current.status, version: current.version, replayed: true };

      if (current.status !== input.expectedStatus || current.version !== input.expectedVersion) {
        throw new BillingConcurrencyError();
      }
      const updated = await tx.$queryRaw<SubscriptionRow[]>`
        UPDATE "organization_subscriptions"
        SET "status" = ${input.nextStatus}::"BillingSubscriptionStatus",
            "version" = "version" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "organizationId" = ${input.organizationId}
          AND "id" = ${input.subscriptionId}
          AND "status" = ${input.expectedStatus}::"BillingSubscriptionStatus"
          AND "version" = ${input.expectedVersion}
        RETURNING "id", "organizationId", "status", "version"
      `;
      const result = updated[0];
      if (!result) throw new BillingConcurrencyError();
      await tx.$executeRaw`
        INSERT INTO "subscription_history"
          ("id", "subscriptionId", "idempotencyKey", "fromStatus", "toStatus", "source", "reason", "occurredAt")
        VALUES (${randomUUID()}, ${input.subscriptionId}, ${input.idempotencyKey},
          ${input.expectedStatus}::"BillingSubscriptionStatus",
          ${input.nextStatus}::"BillingSubscriptionStatus", ${input.source}, ${input.reason ?? null}, CURRENT_TIMESTAMP)
      `;
      const lifecycleTemplate = input.nextStatus === "EXPIRED"
        ? (input.expectedStatus === "TRIALING" ? "TRIAL_EXPIRED" : "SUBSCRIPTION_EXPIRED")
        : input.nextStatus === "CANCELED" ? "SUBSCRIPTION_CANCELED"
          : input.nextStatus === "ACTIVE" && input.expectedStatus !== "ACTIVE" ? "SUBSCRIPTION_ACTIVATED" : null;
      if (lifecycleTemplate) {
        const recipients = await tx.$queryRaw<Array<{ recipient: string | null }>>`
          SELECT COALESCE(NULLIF(o."billingEmail",''),bc."contactEmail",
            (SELECT u.email FROM users u WHERE u."organizationId"=o.id AND u."isActive"=true AND u.role='BUYER' ORDER BY u."createdAt" LIMIT 1)) AS recipient
          FROM organizations o LEFT JOIN billing_customers bc ON bc."organizationId"=o.id
          WHERE o.id=${input.organizationId} AND o."deletedAt" IS NULL
        `;
        const recipient = recipients[0]?.recipient;
        if (recipient && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
          await tx.emailOutbox.createMany({ data: [{
            organizationId: input.organizationId, recipient: recipient.toLowerCase(), template: lifecycleTemplate,
            payload: lifecycleTemplate === "TRIAL_EXPIRED"
              ? {
                  ...(current.currentPeriodStart ? { trialStartsAt: current.currentPeriodStart.toISOString() } : {}),
                  ...(current.trialEndsAt ? { trialEndsAt: current.trialEndsAt.toISOString() } : {}),
                }
              : { subscriptionId: input.subscriptionId },
            idempotencyKey: `billing-transition:${input.idempotencyKey}:${lifecycleTemplate}`,
          }], skipDuplicates: true });
        }
      }
      return { status: result.status, version: result.version, replayed: false };
    });
  }

  private validateIdempotencyKey(value: string): void {
    if (!value.trim() || value.length > 200) throw new TypeError("Idempotency key must contain 1 to 200 characters");
  }
}
