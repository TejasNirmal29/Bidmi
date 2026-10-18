import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import catalog from "../../../../data/iravya-procurement-catalog.json" with { type: "json" };
import { IravyaOfferTier, IravyaProcurementTier, IravyaRequestStatus } from "@prisma/client.ts";
import { Prisma } from "@prisma/client.ts";
import { prisma } from "@/lib/prisma.mts";
import { AppError } from "@/middlewares/error.middleware.mts";
import { assertUploaderOwnedFile } from "@/modules/upload/upload-access.mts";
import { generateEntityCode } from "@/utils/entityCode.mts";
import { assertSafeContent, scanForVirus, UPLOAD_BASE_DIR, VIRUS_SCAN_ENABLED } from "@/middlewares/upload.mts";
import AuditService from "@/utils/audit.service.mts";
import { AUDIT, type AuditAction } from "@/constants/main.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";
import type { ConfigureSubscriptionDtoType, CreateRequestDtoType, ReceiveOffersDtoType, UpdateRequestDtoType } from "./validation.mts";
import { effectiveSubscriptionStatus, offerTiersForSubscription } from "./subscriptionSyncPolicy.mts";
import { appendSubscriptionSyncFailure, subscriptionSyncFailurePlan } from "./subscriptionSyncOutboxPolicy.mts";

type CatalogRow = { category: string; item: string };
type CatalogData = Record<string, CatalogRow[]>;
const catalogData = catalog as CatalogData;
const PUBLIC_RIPL_DELIVERY_ERROR = "RIPL delivery failed. Contact your Bidmi administrator.";
const isProduction = process.env.NODE_ENV === "production";
const isSecureRuntime = isProduction || process.env.NODE_ENV === "staging";

async function recordRiplDelivery(tx: Prisma.TransactionClient, req: import("express").Request) {
  const idempotencyKey = req.get("idempotency-key");
  if (!idempotencyKey) throw new AppError("Webhook delivery ID is missing", 401);
  await tx.$executeRaw`DELETE FROM "iravya_procurement_webhook_events" WHERE "created_at" < NOW() - INTERVAL '10 minutes'`;
  const inserted = await tx.$queryRaw<Array<{ idempotency_key: string }>>`
    INSERT INTO "iravya_procurement_webhook_events" ("idempotency_key")
    VALUES (${idempotencyKey})
    ON CONFLICT ("idempotency_key") DO NOTHING
    RETURNING "idempotency_key"
  `;
  if (inserted.length === 0) throw new AppError("This signed delivery was already processed", 409);
}

function publicRiplDeliveryError(detail: string, requestId: string) {
  console.error("[iravya-procurement] RIPL delivery failed", { requestId, detail });
  // Infrastructure diagnostics belong in server logs, not customer API payloads.
  return PUBLIC_RIPL_DELIVERY_ERROR;
}

function redactStoredDeliveryError<T extends { lastDeliveryError: string | null }>(request: T): T {
  return request.lastDeliveryError
    ? { ...request, lastDeliveryError: PUBLIC_RIPL_DELIVERY_ERROR }
    : request;
}

function recordRequestEvent(
  action: AuditAction,
  request: { id: string; requestCode: string; organizationId: string },
  actor?: JWTPayload,
  changePayload?: Record<string, unknown>,
) {
  void AuditService.log({
    action,
    entityType: "IravyaServiceRequest",
    entityId: request.id,
    organizationId: request.organizationId,
    performedByUserId: actor?.sub,
    description: request.requestCode,
    changePayload,
  });
}

function isHttpsEndpoint(value: string | undefined) {
  if (!value) return false;
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

const requestInclude = {
  requester: { select: { id: true, name: true, email: true } },
  approver: { select: { id: true, name: true, email: true } },
  items: { orderBy: { sortPosition: "asc" as const } },
  attachments: true,
  offers: { orderBy: { tier: "asc" as const } },
};

async function activeSubscription(organizationId: string) {
  const subscription = await prisma.iravyaProcurementSubscription.upsert({
    where: { organizationId },
    create: {
      organizationId,
      status: "ACTIVE",
      tier: "TRIAL",
      monthlyRequestLimit: 5,
      // A platform admin must assign one company catalog before requests can be created.
      catalogIndustries: [],
    },
    update: {},
  });
  const now = new Date();
  if (!subscription || effectiveSubscriptionStatus(subscription, now) !== "ACTIVE") {
    throw new AppError("Iravya Procurement is not active for this organization", 403);
  }
  return subscription;
}

function assertCatalogSelection(industry: string, items: Array<{ category: string; itemName: string }>, industries: string[]) {
  if (!industries.includes(industry) || !catalogData[industry]) {
    throw new AppError("This industry catalog is not enabled for your subscription", 400);
  }
  for (const item of items) {
    const found = catalogData[industry].some(
      (row) => row.category === item.category && row.item === item.itemName,
    );
    if (!found) throw new AppError(`Item is not in the ${industry} catalog: ${item.itemName}`, 400);
  }
}

function assertAttachmentsOwned(attachments: Array<{ fileUrl: string }>, actor: JWTPayload, existingUrls: string[] = []) {
  const existing = new Set(existingUrls);
  for (const attachment of attachments) {
    if (!existing.has(attachment.fileUrl)) assertUploaderOwnedFile(attachment.fileUrl, actor.sub);
  }
}

async function toRequest(id: string, organizationId: string) {
  const [row, subscription] = await Promise.all([
    prisma.iravyaServiceRequest.findFirst({ where: { id, organizationId }, include: requestInclude }),
    prisma.iravyaProcurementSubscription.findUnique({ where: { organizationId }, select: { tier: true } }),
  ]);
  if (!row) throw new AppError("Service request not found", 404);
  const eligibleTiers = new Set(offerTiersForSubscription(subscription?.tier ?? IravyaProcurementTier.TRIAL));
  const files = await prisma.iravyaServiceOfferAttachment.findMany({ where: { requestId: id, publishedAt: { not: null } } });
  return {
    ...row,
    availableOfferTiers: [...eligibleTiers],
    lastDeliveryError: row.lastDeliveryError ? PUBLIC_RIPL_DELIVERY_ERROR : null,
    offers: row.offers.filter((offer) => eligibleTiers.has(offer.tier)).map((offer) => ({
      ...offer,
      description: [offer.serviceDetails, offer.followUpDetails].filter(Boolean).join("\n\n"),
      attachments: files.filter((file) => file.tier === offer.tier).map(({ id: attachmentId, displayName, mimeType, fileSizeBytes }) => ({ id: attachmentId, displayName, mimeType, fileSizeBytes })),
    })),
  };
}

async function submitRequestWithQuota(id: string, actor: JWTPayload) {
  const organizationId = actor.organizationId!;
  const request = await toRequest(id, organizationId);
  if (request.requesterId !== actor.sub && actor.buyerPermission !== "PROCUREMENT_ADMIN") {
    throw new AppError("Only the requester or a procurement admin can submit this request", 403);
  }
  if (request.status !== IravyaRequestStatus.DRAFT && request.status !== IravyaRequestStatus.CHANGES_REQUESTED) {
    throw new AppError("This request cannot be submitted in its current status", 409);
  }
  const subscription = await activeSubscription(organizationId);
  assertCatalogSelection(request.industry, request.items, subscription.catalogIndustries);
  const periodStart = new Date();
  periodStart.setDate(1);
  periodStart.setHours(0, 0, 0, 0);
  const submitted = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:iravya-request-quota`}))`;
    if (subscription.monthlyRequestLimit != null) {
      const used = await tx.iravyaServiceRequest.count({
        where: { organizationId, id: { not: id }, submittedAt: { gte: periodStart }, status: { not: IravyaRequestStatus.DRAFT } },
      });
      if (used >= subscription.monthlyRequestLimit) throw new AppError("Monthly Iravya request allowance reached", 403);
    }
    const changed = await tx.iravyaServiceRequest.updateMany({
      where: { id, organizationId, status: request.status },
      data: { status: IravyaRequestStatus.PENDING_APPROVAL, submittedAt: new Date(), reviewNote: null },
    });
    if (changed.count !== 1) throw new AppError("This request changed before it could be submitted", 409);
    return tx.iravyaServiceRequest.findUniqueOrThrow({ where: { id }, include: requestInclude });
  });
  recordRequestEvent(AUDIT.IRAVYA_REQUEST_SUBMITTED, submitted, actor);
  return submitted;
}

async function sendToRipl(requestId: string, actor?: JWTPayload) {
  const request = await prisma.iravyaServiceRequest.findUnique({
    where: { id: requestId },
    include: {
      organization: { select: { name: true, companyName: true } },
      requester: { select: { name: true, email: true, phone: true } },
      items: { orderBy: { sortPosition: "asc" } },
      attachments: true,
    },
  });
  if (!request) throw new AppError("Service request not found", 404);
  const subscription = await prisma.iravyaProcurementSubscription.findUnique({
    where: { organizationId: request.organizationId },
    select: { tier: true, status: true, startsAt: true, endsAt: true, syncVersion: true },
  });
  const availableOfferTiers = offerTiersForSubscription(subscription?.tier ?? IravyaProcurementTier.TRIAL);
  await prisma.iravyaServiceRequest.update({ where: { id: requestId }, data: { availableOfferTiers } });

  const url = process.env.RIPL_PROCUREMENT_WEBHOOK_URL?.trim();
  const secret = process.env.RIPL_PROCUREMENT_WEBHOOK_SECRET;
  const publicApi = process.env.BIDMI_PUBLIC_API_URL?.trim().replace(/\/$/, "");
  const insecureEndpoint = isProduction && (!isHttpsEndpoint(url) || (publicApi !== undefined && !isHttpsEndpoint(publicApi)));
  if (!url || !secret || secret.trim().length < 32 || insecureEndpoint || (request.attachments.length > 0 && !publicApi)) {
    const deliveryError = !url || !secret || secret.trim().length < 32
      ? "RIPL endpoint or a 32-character shared secret is not configured"
      : insecureEndpoint
        ? "RIPL and Bidmi public API endpoints must use HTTPS in production"
        : "BIDMI_PUBLIC_API_URL is required to share request attachments securely";
    const visibleDeliveryError = publicRiplDeliveryError(deliveryError, requestId);
    const failed = await prisma.iravyaServiceRequest.update({
      where: { id: requestId },
      data: {
        status: IravyaRequestStatus.DELIVERY_FAILED,
        deliveryAttempts: { increment: 1 },
        lastDeliveryError: visibleDeliveryError,
      },
    });
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_DELIVERY_FAILED, request, actor, { error: visibleDeliveryError });
    return failed;
  }

  const body = JSON.stringify({
    schemaVersion: 1,
    source: "BIDMI",
    requestId: request.id,
    requestCode: request.requestCode,
    customer: { organizationName: request.organization.companyName || request.organization.name },
    requester: request.requester,
    request: {
      title: request.title,
      industry: request.industry,
      subscriptionTier: subscription?.tier ?? IravyaProcurementTier.TRIAL,
      subscriptionStatus: subscription ? effectiveSubscriptionStatus(subscription, new Date()) : "EXPIRED",
      subscriptionVersion: subscription?.syncVersion ?? 0,
      description: request.description,
      deliveryLocation: request.deliveryLocation,
      requiredBy: request.requiredBy?.toISOString() ?? null,
      urgency: request.urgency,
      availableOfferTiers,
      items: request.items.map((item) => ({
        category: item.category,
        item: item.itemName,
        quantity: Number(item.quantity),
        unit: item.unit,
        specification: item.specification,
      })),
      attachments: request.attachments.map(({ id, displayName, mimeType, fileSizeBytes }) => ({
        displayName,
        downloadUrl: `${publicApi}/api/v1/bid/iravya-procurement/ripl/${request.id}/attachments/${id}`,
        mimeType,
        fileSizeBytes,
      })),
      approvedAt: request.approvedAt?.toISOString() ?? null,
    },
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const deliveryId = randomUUID();

  try {
    const target = new URL(url);
    const signature = createHmac("sha256", secret).update(`${timestamp}.${deliveryId}.POST.${target.pathname}${target.search}.${body}`).digest("hex");
    const response = await fetch(target, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-iravya-timestamp": timestamp,
        "x-iravya-signature": signature,
        "idempotency-key": deliveryId,
      },
      body,
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error(`RIPL returned HTTP ${response.status}`);
    const ack = (await response.json().catch(() => ({}))) as { requestId?: string };
    const sent = await prisma.iravyaServiceRequest.update({
      where: { id: requestId },
      data: {
        status: IravyaRequestStatus.SENT_TO_RIPL,
        riplRequestId: ack.requestId ?? request.requestCode,
        sentToRiplAt: new Date(),
        deliveryAttempts: { increment: 1 },
        lastDeliveryError: null,
      },
    });
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_SENT, request, actor, { riplRequestId: sent.riplRequestId });
    return sent;
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 1000) : "Delivery failed";
    const visibleDeliveryError = publicRiplDeliveryError(detail, requestId);
    const failed = await prisma.iravyaServiceRequest.update({
      where: { id: requestId },
      data: {
        status: IravyaRequestStatus.DELIVERY_FAILED,
        deliveryAttempts: { increment: 1 },
        lastDeliveryError: visibleDeliveryError,
      },
    });
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_DELIVERY_FAILED, request, actor, { error: visibleDeliveryError });
    return failed;
  }
}

type SubscriptionSyncEntry = {
  requestId: string;
  subscriptionVersion: number;
  subscriptionTier: IravyaProcurementTier;
  subscriptionStatus: "ACTIVE" | "SUSPENDED" | "EXPIRED";
  availableOfferTiers: IravyaOfferTier[];
};

async function syncSubscriptionToRipl(entries: SubscriptionSyncEntry[]) {
  const summary = { attempted: entries.length, synced: 0, skipped: 0, failed: 0, missingRequestIds: [] as string[] };
  if (!entries.length) return summary;

  const endpoint = process.env.RIPL_PROCUREMENT_WEBHOOK_URL?.trim().replace(/\/$/, "");
  const secret = process.env.RIPL_PROCUREMENT_WEBHOOK_SECRET;
  if (!endpoint || !secret || secret.trim().length < 32 || (isProduction && !isHttpsEndpoint(endpoint))) {
    console.error("[iravya-procurement] Subscription sync is not configured", { requestCount: entries.length });
    summary.failed = entries.length;
    return summary;
  }

  const chunks: SubscriptionSyncEntry[][] = [];
  for (let index = 0; index < entries.length; index += 100) chunks.push(entries.slice(index, index + 100));
  for (const chunk of chunks) {
    let synced = false;
    for (let attempt = 0; attempt < 3 && !synced; attempt += 1) {
      const body = JSON.stringify({ updates: chunk });
      const timestamp = String(Math.floor(Date.now() / 1000));
      const deliveryId = randomUUID();
      try {
        const target = new URL(endpoint);
        target.pathname = `${target.pathname.replace(/\/$/, "")}/subscription-sync`;
        const signature = createHmac("sha256", secret).update(`${timestamp}.${deliveryId}.POST.${target.pathname}${target.search}.${body}`).digest("hex");
        const response = await fetch(target, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-iravya-timestamp": timestamp,
            "x-iravya-signature": signature,
            "idempotency-key": deliveryId,
          },
          body,
          signal: AbortSignal.timeout(12000),
        });
        if (!response.ok) {
          if (attempt < 2 && (response.status === 429 || response.status >= 500)) {
            await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
            continue;
          }
          throw new Error(`RIPL returned HTTP ${response.status}`);
        }
        const acknowledgement = await response.json() as { data?: { updated?: number; missing?: number; skipped?: number; missingRequestIds?: string[] } };
        const counts = acknowledgement.data;
        if (!counts || typeof counts.updated !== "number" || typeof counts.missing !== "number" || typeof counts.skipped !== "number" || !Number.isInteger(counts.updated) || !Number.isInteger(counts.missing) || !Number.isInteger(counts.skipped) || counts.updated < 0 || counts.missing < 0 || counts.skipped < 0 || counts.updated + counts.missing + counts.skipped !== chunk.length) {
          throw new Error("RIPL returned an invalid subscription sync acknowledgement");
        }
        const missingRequestIds = counts.missingRequestIds ?? [];
        if (!Array.isArray(missingRequestIds) || missingRequestIds.length !== counts.missing || new Set(missingRequestIds).size !== missingRequestIds.length || missingRequestIds.some((id) => !chunk.some((entry) => entry.requestId === id))) {
          throw new Error("RIPL returned missing request counts without matching request IDs");
        }
        summary.synced += counts.updated;
        summary.skipped += counts.skipped;
        summary.failed += counts.missing;
        summary.missingRequestIds.push(...missingRequestIds);
        synced = true;
      } catch (error) {
        if (attempt < 2 && !(error instanceof Error && error.message.startsWith("RIPL returned HTTP 4"))) {
          await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
          continue;
        }
        console.error("[iravya-procurement] Subscription sync batch failed", {
          batchSize: chunk.length,
          attempt: attempt + 1,
          detail: error instanceof Error ? error.message : "Unknown sync failure",
        });
      }
    }
    if (!synced) summary.failed += chunk.length;
  }
  return summary;
}

type SubscriptionSyncOutboxRow = { id: string; payload: unknown; attempts: number; lastError: string | null };

/** Atomically claim one durable batch; SKIP LOCKED supports multiple app replicas. */
async function claimSubscriptionSyncOutbox(filter?: { organizationId: string; subscriptionVersion: number }): Promise<SubscriptionSyncOutboxRow | null> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<SubscriptionSyncOutboxRow[]>`
      WITH candidate AS (
        SELECT "id" FROM "iravya_procurement_sync_outbox"
        WHERE (("status" = 'PENDING' AND "next_attempt_at" <= NOW())
           OR ("status" = 'PROCESSING' AND "locked_at" < NOW() - INTERVAL '5 minutes'))
        AND (${filter?.organizationId ?? null}::text IS NULL OR "organization_id" = ${filter?.organizationId ?? null})
        AND (${filter?.subscriptionVersion ?? null}::integer IS NULL OR "subscription_version" = ${filter?.subscriptionVersion ?? null})
        ORDER BY "created_at", "id"
        LIMIT 1
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "iravya_procurement_sync_outbox" AS outbox
      SET "status" = 'PROCESSING', "locked_at" = NOW(),
          "attempts" = outbox."attempts" + 1, "updated_at" = NOW()
      FROM candidate WHERE outbox."id" = candidate."id"
      RETURNING outbox."id", outbox."payload", outbox."attempts", outbox."last_error" AS "lastError"
    `;
    return rows[0] ?? null;
  });
}

export async function processSubscriptionSyncOutbox(maxBatches = 20, filter?: { organizationId: string; subscriptionVersion: number }) {
  const summary = { attempted: 0, synced: 0, skipped: 0, failed: 0, queued: 0, delivered: 0 };
  for (let index = 0; index < maxBatches; index += 1) {
    const row = await claimSubscriptionSyncOutbox(filter);
    if (!row) break;
    const updates = (row.payload as { updates?: SubscriptionSyncEntry[] })?.updates;
    if (!Array.isArray(updates) || !updates.length || updates.length > 100) {
      await prisma.iravyaProcurementSyncOutbox.update({
        where: { id: row.id },
        data: { status: "DEAD", lockedAt: null, lastError: "Stored subscription sync batch is invalid" },
      });
      summary.failed += 1;
      continue;
    }
    const result = await syncSubscriptionToRipl(updates);
    summary.attempted += result.attempted;
    summary.synced += result.synced;
    summary.skipped += result.skipped;
    summary.failed += result.failed;
    if (result.failed === 0) {
      await prisma.iravyaProcurementSyncOutbox.update({
        where: { id: row.id },
        data: { status: "DELIVERED", lockedAt: null, lastError: row.lastError },
      });
      summary.delivered += 1;
      continue;
    }
    const retryPlan = subscriptionSyncFailurePlan(row.attempts);
    const unresolvedIds = result.missingRequestIds.length
      ? result.missingRequestIds
      : updates.map(({ requestId }) => requestId);
    const failureDetail = `attempt=${row.attempts}; unresolved request IDs=${unresolvedIds.join(",")}; ${result.missingRequestIds.length ? "Racca did not find these request IDs" : "delivery failed; request IDs retained for reconciliation"}`;
    await prisma.iravyaProcurementSyncOutbox.update({
      where: { id: row.id },
      data: {
        status: retryPlan.status,
        lockedAt: null,
        ...(retryPlan.retryDelayMinutes !== null ? { nextAttemptAt: new Date(Date.now() + retryPlan.retryDelayMinutes * 60_000) } : {}),
        lastError: appendSubscriptionSyncFailure(row.lastError, failureDetail),
      },
    });
    if (retryPlan.status === "PENDING") summary.queued += updates.length;
  }
  return summary;
}

export const iravyaProcurementService = {
  async listSubscriptionSyncOutbox(organizationId: string) {
    const rows = await prisma.iravyaProcurementSyncOutbox.findMany({
      where: { organizationId, status: { in: ["PENDING", "DEAD"] }, lastError: { not: null } },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: 100,
      select: { id: true, subscriptionVersion: true, batchNumber: true, status: true, attempts: true, nextAttemptAt: true, lastError: true, payload: true, createdAt: true, updatedAt: true },
    });
    return rows.map(({ payload, ...row }) => {
      const updates = (payload as { updates?: Array<{ requestId?: unknown }> } | null)?.updates;
      const requestIds = Array.isArray(updates)
        ? updates.flatMap((update) => typeof update?.requestId === "string" ? [update.requestId] : [])
        : [];
      return { ...row, requestIds };
    });
  },

  async retrySubscriptionSyncOutbox(id: string, organizationId: string, actorId: string) {
    const current = await prisma.iravyaProcurementSyncOutbox.findFirst({
      where: { id, organizationId, status: "DEAD" },
      select: { attempts: true, lastError: true },
    });
    if (!current) throw new AppError("Dead-letter subscription sync batch not found", 404);
    const result = await prisma.iravyaProcurementSyncOutbox.updateMany({
      where: { id, organizationId, status: "DEAD" },
      data: {
        status: "PENDING",
        attempts: 0,
        nextAttemptAt: new Date(),
        lockedAt: null,
        lastError: appendSubscriptionSyncFailure(current.lastError, `manual requeue by ${actorId}; previous attempts=${current.attempts}; at=${new Date().toISOString()}`),
      },
    });
    if (!result.count) throw new AppError("Subscription sync batch changed; refresh and try again", 409);
    return { id, status: "PENDING" as const };
  },

  async getSubscription(organizationId: string) {
    return prisma.iravyaProcurementSubscription.findUnique({ where: { organizationId } });
  },

  async getSubscriptionSummary(organizationId: string) {
    const subscription = await prisma.iravyaProcurementSubscription.findUnique({
      where: { organizationId },
      select: {
        status: true,
        tier: true,
        monthlyRequestLimit: true,
        catalogIndustries: true,
        defaultIndustry: true,
        startsAt: true,
        endsAt: true,
      },
    });
    const now = new Date();
    const periodStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const requestsUsedThisMonth = await prisma.iravyaServiceRequest.count({
      where: {
        organizationId,
        submittedAt: { gte: periodStart },
        status: { not: IravyaRequestStatus.DRAFT },
      },
    });
    const monthlyRequestLimit = subscription?.monthlyRequestLimit ?? null;

    return {
      status: subscription ? effectiveSubscriptionStatus(subscription, now) : "NOT_CONFIGURED",
      tier: subscription?.tier ?? null,
      monthlyRequestLimit,
      requestsUsedThisMonth,
      requestsRemaining: monthlyRequestLimit == null ? null : Math.max(0, monthlyRequestLimit - requestsUsedThisMonth),
      catalogIndustries: subscription?.catalogIndustries ?? [],
      defaultIndustry: subscription?.defaultIndustry ?? null,
      startsAt: subscription?.startsAt ?? null,
      endsAt: subscription?.endsAt ?? null,
    };
  },

  async getConfig(organizationId: string) {
    const subscription = await activeSubscription(organizationId);
    const enabled = subscription.catalogIndustries.filter((name) => Boolean(catalogData[name]));
    const periodStart = new Date();
    periodStart.setDate(1);
    periodStart.setHours(0, 0, 0, 0);
    const requestsUsedThisMonth = await prisma.iravyaServiceRequest.count({
      where: { organizationId, submittedAt: { gte: periodStart }, status: { not: IravyaRequestStatus.DRAFT } },
    });
    return {
      tier: subscription.tier,
      monthlyRequestLimit: subscription.monthlyRequestLimit,
      requestsUsedThisMonth,
      requestsRemaining: subscription.monthlyRequestLimit == null ? null : Math.max(0, subscription.monthlyRequestLimit - requestsUsedThisMonth),
      defaultIndustry: subscription.defaultIndustry,
      catalogIndustries: enabled.map((name) => ({
        name,
        categories: [...new Set(catalogData[name].map((row) => row.category))],
      })),
    };
  },

  async getCatalog(organizationId: string, industry?: string, category?: string) {
    const subscription = await activeSubscription(organizationId);
    const enabled = subscription.catalogIndustries.filter((name) => Boolean(catalogData[name]));
    if (industry && !enabled.includes(industry)) throw new AppError("Industry catalog is not enabled", 403);
    const selected = industry ? [industry] : enabled;
    return selected.flatMap((name) => {
      const rows = catalogData[name].filter((row) => !category || row.category === category);
      return rows.map((row) => ({ industry: name, category: row.category, item: row.item }));
    });
  },

  async list(organizationId: string, status?: IravyaRequestStatus) {
    const subscription = await activeSubscription(organizationId);
    const eligibleTiers = new Set(offerTiersForSubscription(subscription.tier));
    const requests = await prisma.iravyaServiceRequest.findMany({
      where: { organizationId, ...(status ? { status } : {}) },
      include: requestInclude,
      orderBy: { updatedAt: "desc" },
      take: 200,
    });
    return requests.map((request) => redactStoredDeliveryError({
      ...request,
      availableOfferTiers: [...eligibleTiers],
      offers: request.offers.filter((offer) => eligibleTiers.has(offer.tier)),
    }));
  },

  async get(id: string, organizationId: string) {
    await activeSubscription(organizationId);
    return toRequest(id, organizationId);
  },

  async getAttachmentPath(requestId: string, attachmentId: string) {
    const attachment = await prisma.iravyaServiceRequestAttachment.findFirst({
      where: { id: attachmentId, requestId },
      select: { fileUrl: true },
    });
    if (!attachment || !attachment.fileUrl.startsWith("/uploads/procurement/")) {
      throw new AppError("Request attachment not found", 404);
    }
    const root = path.resolve(UPLOAD_BASE_DIR);
    const relative = attachment.fileUrl.replace(/^\/uploads\//, "");
    const absolute = path.resolve(root, relative);
    if (!absolute.startsWith(`${root}${path.sep}`)) throw new AppError("Invalid attachment path", 400);
    return absolute;
  },

  async create(dto: CreateRequestDtoType, actor: JWTPayload) {
    const organizationId = actor.organizationId!;
    const subscription = await activeSubscription(organizationId);
    assertCatalogSelection(dto.industry, dto.items, subscription.catalogIndustries);
    assertAttachmentsOwned(dto.attachments, actor);
    const requestCode = await generateEntityCode("IRV", "IRV", organizationId);
    const row = await prisma.iravyaServiceRequest.create({
      data: {
        requestCode,
        organizationId,
        title: dto.title,
        industry: dto.industry,
        department: "General",
        projectReference: null,
        description: dto.description ?? null,
        deliveryLocation: dto.deliveryLocation,
        requiredBy: dto.requiredBy ?? null,
        urgency: dto.urgency,
        status: IravyaRequestStatus.DRAFT,
        requesterId: actor.sub,
        submittedAt: null,
        items: { create: dto.items.map((item, sortPosition) => ({ ...item, sortPosition })) },
        attachments: { create: dto.attachments },
      },
      include: requestInclude,
    });
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_CREATED, row, actor);
    return dto.submit ? submitRequestWithQuota(row.id, actor) : row;
  },

  async update(id: string, dto: UpdateRequestDtoType, actor: JWTPayload) {
    const organizationId = actor.organizationId!;
    const current = await toRequest(id, organizationId);
    if (current.requesterId !== actor.sub && actor.buyerPermission !== "PROCUREMENT_ADMIN") throw new AppError("Only the requester or a procurement admin can edit this request", 403);
    if (current.status !== IravyaRequestStatus.DRAFT && current.status !== IravyaRequestStatus.CHANGES_REQUESTED) {
      throw new AppError("Only drafts or returned requests can be edited", 409);
    }
    const subscription = await activeSubscription(organizationId);
    if (dto.industry || dto.items) assertCatalogSelection(dto.industry ?? current.industry, dto.items ?? current.items, subscription.catalogIndustries);
    if (dto.attachments) assertAttachmentsOwned(dto.attachments, actor, current.attachments.map((attachment) => attachment.fileUrl));
    await prisma.$transaction(async (tx) => {
      if (dto.items) await tx.iravyaServiceRequestItem.deleteMany({ where: { requestId: id } });
      if (dto.attachments) await tx.iravyaServiceRequestAttachment.deleteMany({ where: { requestId: id } });
      await tx.iravyaServiceRequest.update({
        where: { id },
        data: {
          ...(dto.title !== undefined && { title: dto.title }),
          ...(dto.industry !== undefined && { industry: dto.industry }),
          ...(dto.description !== undefined && { description: dto.description }),
          ...(dto.deliveryLocation !== undefined && { deliveryLocation: dto.deliveryLocation }),
          ...(dto.requiredBy !== undefined && { requiredBy: dto.requiredBy }),
          ...(dto.urgency !== undefined && { urgency: dto.urgency }),
          ...(dto.items && { items: { create: dto.items.map((item, sortPosition) => ({ ...item, sortPosition })) } }),
          ...(dto.attachments && { attachments: { create: dto.attachments } }),
        },
      });
    });
    const updated = await toRequest(id, organizationId);
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_UPDATED, updated, actor);
    return updated;
  },

  async submit(id: string, actor: JWTPayload) {
    return submitRequestWithQuota(id, actor);
  },

  async review(id: string, decision: "APPROVE" | "REQUEST_CHANGES" | "REJECT", note: string | null | undefined, actor: JWTPayload) {
    const request = await toRequest(id, actor.organizationId!);
    if (request.status !== IravyaRequestStatus.PENDING_APPROVAL) throw new AppError("Only requests awaiting approval can be reviewed", 409);
    if (decision !== "APPROVE") {
      const reviewed = await prisma.iravyaServiceRequest.update({
        where: { id },
        data: { status: decision === "REJECT" ? IravyaRequestStatus.REJECTED : IravyaRequestStatus.CHANGES_REQUESTED, approvedById: actor.sub, approvedAt: null, reviewNote: note ?? null },
        include: requestInclude,
      });
      recordRequestEvent(decision === "REJECT" ? AUDIT.IRAVYA_REQUEST_REJECTED : AUDIT.IRAVYA_REQUEST_CHANGES_REQUESTED, reviewed, actor, { note: note ?? null });
      return reviewed;
    }
    await prisma.iravyaServiceRequest.update({
      where: { id },
      data: { status: IravyaRequestStatus.APPROVED, approvedById: actor.sub, approvedAt: new Date(), reviewNote: note ?? null },
    });
    recordRequestEvent(AUDIT.IRAVYA_REQUEST_APPROVED, request, actor, { note: note ?? null });
    await sendToRipl(id, actor);
    return toRequest(id, actor.organizationId!);
  },

  async retryDelivery(id: string, actor: JWTPayload) {
    const request = await toRequest(id, actor.organizationId!);
    if (request.status !== IravyaRequestStatus.DELIVERY_FAILED && request.status !== IravyaRequestStatus.APPROVED) throw new AppError("Only approved requests with failed delivery can be retried", 409);
    await sendToRipl(id, actor);
    return toRequest(id, actor.organizationId!);
  },

  async receiveOffers(requestId: string, payload: ReceiveOffersDtoType, req: import("express").Request) {
    const request = await prisma.iravyaServiceRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new AppError("Service request not found", 404);
    if (request.status !== IravyaRequestStatus.SENT_TO_RIPL && request.status !== IravyaRequestStatus.RESPONSE_RECEIVED) throw new AppError("Offers can only be added to a request sent to RIPL", 409);
    const subscription = await prisma.iravyaProcurementSubscription.findUnique({ where: { organizationId: request.organizationId } });
    if (!subscription || effectiveSubscriptionStatus(subscription, new Date()) !== "ACTIVE") throw new AppError("Subscription is inactive", 403);
    const eligible = new Set(offerTiersForSubscription(subscription.tier));
    if (payload.offers.some((offer) => !eligible.has(offer.tier as IravyaOfferTier))) throw new AppError("Offer tier is not included in the customer's subscription", 403);
    const attachmentIds = payload.offers.flatMap((offer) => offer.attachmentIds ?? []);
    if (new Set(attachmentIds).size !== attachmentIds.length) throw new AppError("An offer attachment cannot be reused across tiers", 400);
    const attachments = attachmentIds.length ? await prisma.iravyaServiceOfferAttachment.findMany({ where: { id: { in: attachmentIds }, requestId } }) : [];
    if (attachments.length !== attachmentIds.length) throw new AppError("One or more offer files do not belong to this request", 400);
    const existingAttachments = await prisma.iravyaServiceOfferAttachment.findMany({
      where: { requestId },
      select: { id: true, storedPath: true },
    });
    const retainedAttachmentIds = new Set(attachmentIds);
    const removedAttachments = existingAttachments.filter((attachment) => !retainedAttachmentIds.has(attachment.id));
    for (const offer of payload.offers) {
      const tierAttachments = attachments.filter((attachment) => (offer.attachmentIds ?? []).includes(attachment.id));
      if (tierAttachments.some((attachment) => attachment.tier !== offer.tier)) throw new AppError("Offer file is linked to a different service tier", 400);
    }
    await prisma.$transaction(async (tx) => {
      await recordRiplDelivery(tx, req);
      for (const offer of payload.offers) {
        await tx.iravyaServiceOffer.upsert({
          where: { requestId_tier: { requestId, tier: offer.tier as IravyaOfferTier } },
          create: { requestId, tier: offer.tier as IravyaOfferTier, publicName: offer.publicName ?? offer.tier, price: offer.price, currency: offer.currency ?? "INR", serviceDetails: offer.description ?? offer.serviceDetails ?? "", followUpDetails: offer.description ? "" : offer.followUpDetails ?? "", responseTarget: null, exclusions: null, validUntil: offer.validUntil ? new Date(offer.validUntil) : null, proposalUrl: offer.proposalUrl },
          update: { publicName: offer.publicName ?? offer.tier, price: offer.price, currency: offer.currency ?? "INR", serviceDetails: offer.description ?? offer.serviceDetails ?? "", followUpDetails: offer.description ? "" : offer.followUpDetails ?? "", responseTarget: null, exclusions: null, validUntil: offer.validUntil ? new Date(offer.validUntil) : null, proposalUrl: offer.proposalUrl, receivedAt: new Date() },
        });
        await tx.iravyaServiceOfferAttachment.deleteMany({
          where: { requestId, tier: offer.tier as IravyaOfferTier, id: { notIn: offer.attachmentIds ?? [] } },
        });
      }
      if (attachmentIds.length) {
        await tx.iravyaServiceOfferAttachment.updateMany({
          where: { requestId, id: { in: attachmentIds } },
          data: { publishedAt: new Date() },
        });
      }
      await tx.iravyaServiceOfferAttachment.deleteMany({ where: { requestId, tier: { notIn: payload.offers.map(({ tier }) => tier as IravyaOfferTier) } } });
      await tx.iravyaServiceOffer.deleteMany({ where: { requestId, tier: { notIn: payload.offers.map(({ tier }) => tier as IravyaOfferTier) } } });
      await tx.iravyaServiceRequest.update({ where: { id: requestId }, data: { status: payload.offers.length ? IravyaRequestStatus.RESPONSE_RECEIVED : IravyaRequestStatus.SENT_TO_RIPL, responseReceivedAt: payload.offers.length ? new Date() : null } });
    });
    const attachmentRoot = path.resolve(UPLOAD_BASE_DIR, "procurement", "offers");
    const cleanupResults = await Promise.allSettled(removedAttachments.map(async (attachment) => {
      const filePath = path.resolve(UPLOAD_BASE_DIR, attachment.storedPath);
      if (filePath.startsWith(`${attachmentRoot}${path.sep}`)) await fs.rm(filePath, { force: true });
    }));
    cleanupResults.forEach((result, index) => {
      if (result.status === "rejected") {
        console.error("[iravya-procurement] Removed offer file could not be deleted", {
          requestId,
          attachmentId: removedAttachments[index]?.id,
        });
      }
    });
    recordRequestEvent(AUDIT.IRAVYA_OFFERS_RECEIVED, request, undefined, { tiers: payload.offers.map((offer) => offer.tier) });
    return toRequest(requestId, request.organizationId);
  },

  async updateStatusFromRipl(requestId: string, status: "IN_PROGRESS" | "COMPLETED", req: import("express").Request) {
    const request = await prisma.$transaction(async (tx) => {
      await recordRiplDelivery(tx, req);
      const current = await tx.iravyaServiceRequest.findUnique({ where: { id: requestId } });
      if (!current) throw new AppError("Service request not found", 404);
      if (current.status === status) return current;
      if (status === "IN_PROGRESS" && current.status !== IravyaRequestStatus.OFFER_SELECTED) throw new AppError("RIPL can start only after an offer is selected", 409);
      if (status === "COMPLETED" && current.status !== IravyaRequestStatus.IN_PROGRESS) throw new AppError("RIPL can complete only an in-progress request", 409);
      return tx.iravyaServiceRequest.update({ where: { id: requestId }, data: { status } });
    });
    if (request.status === status) recordRequestEvent(AUDIT.IRAVYA_REQUEST_STATUS_UPDATED, request, undefined, { status });
    return toRequest(requestId, request.organizationId);
  },

  async listMessages(requestId: string, organizationId?: string) {
    const request = organizationId
      ? await toRequest(requestId, organizationId)
      : await prisma.iravyaServiceRequest.findUnique({ where: { id: requestId }, select: { id: true, status: true } });
    if (!request) throw new AppError("Service request not found", 404);
    return prisma.iravyaServiceMessage.findMany({ where: { requestId }, orderBy: { createdAt: "asc" } });
  },

  async sendMessage(requestId: string, message: string, senderRole: "BUYER" | "RIPL", senderName: string, organizationId?: string, deliveryRequest?: import("express").Request) {
    const request = organizationId
      ? await toRequest(requestId, organizationId)
      : await prisma.iravyaServiceRequest.findUnique({ where: { id: requestId }, select: { id: true, status: true } });
    if (!request) throw new AppError("Service request not found", 404);
    const messageStatuses: string[] = [IravyaRequestStatus.SENT_TO_RIPL, IravyaRequestStatus.RESPONSE_RECEIVED, IravyaRequestStatus.OFFER_SELECTED, IravyaRequestStatus.IN_PROGRESS];
    if (!messageStatuses.includes(request.status)) {
      throw new AppError("Messages are available after the request reaches RIPL", 409);
    }
    if (!deliveryRequest) return prisma.iravyaServiceMessage.create({ data: { requestId, senderRole, senderName: senderName.slice(0, 160), message } });
    return prisma.$transaction(async (tx) => {
      await recordRiplDelivery(tx, deliveryRequest);
      return tx.iravyaServiceMessage.create({ data: { requestId, senderRole, senderName: senderName.slice(0, 160), message } });
    });
  },

  async saveRiplOfferAttachment(requestId: string, tier: IravyaOfferTier, file: Express.Multer.File, req: import("express").Request) {
    const request = await prisma.iravyaServiceRequest.findUnique({ where: { id: requestId }, select: { id: true, organizationId: true, status: true, availableOfferTiers: true } });
    if (!request) throw new AppError("Service request not found", 404);
    const subscription = await prisma.iravyaProcurementSubscription.findUnique({ where: { organizationId: request.organizationId }, select: { tier: true, status: true } });
    if (!subscription || subscription.status !== "ACTIVE" || subscription.tier === IravyaProcurementTier.TRIAL) {
      throw new AppError("Customer-ready files are available on active paid Iravya Procurement plans only", 403);
    }
    const eligible = offerTiersForSubscription(subscription.tier);
    if (!eligible.includes(tier)) throw new AppError("This service tier is not included in the customer's subscription", 403);
    const offerStatuses: string[] = [IravyaRequestStatus.SENT_TO_RIPL, IravyaRequestStatus.RESPONSE_RECEIVED];
    if (!offerStatuses.includes(request.status)) throw new AppError("Offer files cannot be changed after a tier is selected", 409);
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedTypes: Record<string, string> = {
      ".pdf": "application/pdf",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".png": "image/png",
      ".webp": "image/webp",
      ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    };
    if (file.size > 10 * 1024 * 1024 || allowedTypes[ext] !== file.mimetype.toLowerCase()) {
      throw new AppError("Upload a valid PDF, image, Word, or Excel file up to 10 MB", 400);
    }
    if (isSecureRuntime && !VIRUS_SCAN_ENABLED) {
      throw new AppError("Secure file scanning is unavailable. Contact your Bidmi administrator.", 503);
    }
    const safeExt = ext.replace(/[^.a-z0-9]/g, "").slice(0, 10);
    const tempRoot = path.resolve(UPLOAD_BASE_DIR, "_tmp");
    const tempPath = path.join(tempRoot, `iravya-offer-${randomUUID()}${safeExt}`);
    await fs.mkdir(tempRoot, { recursive: true });
    await fs.writeFile(tempPath, file.buffer, { flag: "wx" });
    try {
      await assertSafeContent({ filePath: tempPath, originalName: path.basename(file.originalname), mime: file.mimetype });
      await scanForVirus(tempPath);
    } finally {
      await fs.rm(tempPath, { force: true });
    }
    const filename = `${randomUUID()}${ext}`;
    const relativePath = path.join("procurement", "offers", filename);
    const absolutePath = path.resolve(UPLOAD_BASE_DIR, relativePath);
    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    await fs.writeFile(absolutePath, file.buffer, { flag: "wx" });
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`iravya-offer-attachments:${requestId}:${tier}`}))`;
        const currentFileCount = await tx.iravyaServiceOfferAttachment.count({ where: { requestId, tier } });
        if (currentFileCount >= 5) throw new AppError("A service offer can include up to 5 files", 400);
        await recordRiplDelivery(tx, req);
        return tx.iravyaServiceOfferAttachment.create({
          data: { requestId, tier, displayName: path.basename(file.originalname).slice(0, 200), storedPath: relativePath, mimeType: file.mimetype, fileSizeBytes: file.size },
        });
      });
    } catch (error) {
      await fs.rm(absolutePath, { force: true });
      throw error;
    }
  },

  async getRiplOfferAttachmentPath(requestId: string, attachmentId: string) {
    const attachment = await prisma.iravyaServiceOfferAttachment.findFirst({ where: { id: attachmentId, requestId } });
    if (!attachment) throw new AppError("Offer attachment not found", 404);
    const root = path.resolve(UPLOAD_BASE_DIR, "procurement", "offers");
    const absolute = path.resolve(UPLOAD_BASE_DIR, attachment.storedPath);
    if (!absolute.startsWith(`${root}${path.sep}`)) throw new AppError("Invalid offer attachment path", 400);
    return { filePath: absolute, displayName: attachment.displayName, mimeType: attachment.mimeType };
  },

  async getBuyerOfferAttachment(requestId: string, tier: IravyaOfferTier, attachmentId: string, organizationId: string) {
    const request = await toRequest(requestId, organizationId);
    const attachment = await prisma.iravyaServiceOfferAttachment.findFirst({ where: { id: attachmentId, requestId, tier, publishedAt: { not: null } } });
    if (!attachment || !request.offers.some((offer) => offer.tier === tier)) throw new AppError("Offer attachment not found", 404);
    const root = path.resolve(UPLOAD_BASE_DIR, "procurement", "offers");
    const filePath = path.resolve(UPLOAD_BASE_DIR, attachment.storedPath);
    if (!filePath.startsWith(`${root}${path.sep}`)) throw new AppError("Invalid offer attachment path", 400);
    return { filePath, displayName: attachment.displayName, mimeType: attachment.mimeType };
  },

  async selectOffer(id: string, tier: IravyaOfferTier, actor: JWTPayload) {
    const organizationId = actor.organizationId!;
    const selection = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:iravya-subscription-sync`}))`;
      const subscription = await tx.iravyaProcurementSubscription.findUnique({ where: { organizationId } });
      const now = new Date();
      if (!subscription || subscription.status !== "ACTIVE" || subscription.startsAt > now || (subscription.endsAt && subscription.endsAt < now)) {
        throw new AppError("Iravya Procurement is not active for this organization", 403);
      }
      if (!offerTiersForSubscription(subscription.tier).includes(tier)) {
        throw new AppError("This service tier is no longer included in the customer's subscription", 403);
      }
      const request = await tx.iravyaServiceRequest.findFirst({ where: { id, organizationId }, include: requestInclude });
      if (!request) throw new AppError("Service request not found", 404);
      if (request.requesterId !== actor.sub && actor.buyerPermission !== "PROCUREMENT_ADMIN") throw new AppError("Only the requester or a procurement admin can select an offer", 403);
      const retrying = request.status === IravyaRequestStatus.OFFER_SELECTED && request.selectedTier === tier;
      if (request.status !== IravyaRequestStatus.RESPONSE_RECEIVED && !retrying) throw new AppError("No offer is ready to select", 409);
      if (!request.offers.some((offer) => offer.tier === tier)) throw new AppError("Selected offer not found", 404);
      if (retrying) return { request, newlySelected: false };
      const changed = await tx.iravyaServiceRequest.updateMany({
        where: { id, organizationId, status: IravyaRequestStatus.RESPONSE_RECEIVED },
        data: { status: IravyaRequestStatus.OFFER_SELECTED, selectedTier: tier, selectedAt: now },
      });
      if (changed.count !== 1) throw new AppError("This request changed before the offer could be selected", 409);
      return { request: await tx.iravyaServiceRequest.findUniqueOrThrow({ where: { id }, include: requestInclude }), newlySelected: true };
    });
    const request = selection.request;
    if (selection.newlySelected) recordRequestEvent(AUDIT.IRAVYA_OFFER_SELECTED, request, actor, { tier });
    const endpoint = process.env.RIPL_PROCUREMENT_WEBHOOK_URL?.trim().replace(/\/$/, "");
    const secret = process.env.RIPL_PROCUREMENT_WEBHOOK_SECRET;
    if (!endpoint || !secret || secret.trim().length < 32 || !request.riplRequestId || (process.env.NODE_ENV === "production" && !isHttpsEndpoint(endpoint))) {
      const detail = "Offer selection is saved in Bidmi, but the RIPL selection callback is not configured";
      const visibleDeliveryError = publicRiplDeliveryError(detail, id);
      await prisma.iravyaServiceRequest.update({ where: { id }, data: { lastDeliveryError: visibleDeliveryError } });
      return toRequest(id, actor.organizationId!);
    }
    const body = JSON.stringify({ requestId: id, requestCode: request.requestCode, selectedTier: tier, selectedAt: request.selectedAt?.toISOString() ?? new Date().toISOString() });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const deliveryId = randomUUID();
    try {
      const target = new URL(`${endpoint}/${encodeURIComponent(request.riplRequestId)}/selection`);
      const signature = createHmac("sha256", secret).update(`${timestamp}.${deliveryId}.POST.${target.pathname}${target.search}.${body}`).digest("hex");
      const response = await fetch(target, {
        method: "POST",
        headers: { "content-type": "application/json", "x-iravya-timestamp": timestamp, "x-iravya-signature": signature, "idempotency-key": deliveryId },
        body,
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) throw new Error(`RIPL returned HTTP ${response.status}`);
      await prisma.iravyaServiceRequest.update({ where: { id }, data: { lastDeliveryError: null } });
    } catch (error) {
      const detail = error instanceof Error ? `Offer selected in Bidmi; RIPL update failed: ${error.message}`.slice(0, 1000) : "Offer selected in Bidmi; RIPL update failed";
      const visibleDeliveryError = publicRiplDeliveryError(detail, id);
      await prisma.iravyaServiceRequest.update({ where: { id }, data: { lastDeliveryError: visibleDeliveryError } });
    }
    return toRequest(id, actor.organizationId!);
  },

  async configureSubscription(organizationId: string, dto: ConfigureSubscriptionDtoType) {
    if (dto.catalogIndustries.some((industry) => !catalogData[industry])) {
      throw new AppError("One or more industry catalogs are not recognized", 400);
    }
    if (dto.defaultIndustry !== dto.catalogIndustries[0]) {
      throw new AppError("The company's default industry must match its single enabled catalog", 400);
    }
    const tierDefaultRequestLimit = { TRIAL: 5, SILVER: 15, GOLD: 25, PLATINUM: 50 } as const;
    const monthlyRequestLimit = dto.monthlyRequestLimit === undefined
      ? tierDefaultRequestLimit[dto.tier]
      : dto.monthlyRequestLimit;
    const refreshableStatuses: IravyaRequestStatus[] = [
      IravyaRequestStatus.DRAFT,
      IravyaRequestStatus.PENDING_APPROVAL,
      IravyaRequestStatus.APPROVED,
      IravyaRequestStatus.CHANGES_REQUESTED,
      IravyaRequestStatus.DELIVERY_FAILED,
      IravyaRequestStatus.SENT_TO_RIPL,
      IravyaRequestStatus.RESPONSE_RECEIVED,
    ];
    const queued = await prisma.$transaction(async (tx) => {
      // Selection uses the same lock, so a downgrade and an offer award cannot pass
      // each other's subscription check concurrently.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${organizationId}:iravya-subscription-sync`}))`;
      const subscription = await tx.iravyaProcurementSubscription.upsert({
        where: { organizationId },
        create: { organizationId, ...dto, monthlyRequestLimit, syncVersion: 1 },
        update: { ...dto, monthlyRequestLimit, syncVersion: { increment: 1 } },
      });
      const availableOfferTiers = offerTiersForSubscription(subscription.tier);
      await tx.iravyaServiceRequest.updateMany({
        where: { organizationId, status: { in: refreshableStatuses } },
        data: { availableOfferTiers },
      });
      const requestsToRefresh = await tx.iravyaServiceRequest.findMany({
        where: {
          organizationId,
          // Include approved/in-flight delivery failures as well: their first
          // webhook may still be in flight. A not-found sync is retried durably.
          status: {
            in: [
              IravyaRequestStatus.APPROVED,
              IravyaRequestStatus.DELIVERY_FAILED,
              IravyaRequestStatus.SENT_TO_RIPL,
              IravyaRequestStatus.RESPONSE_RECEIVED,
            ],
          },
        },
        select: { id: true },
        orderBy: { id: "asc" },
      });
      const status = effectiveSubscriptionStatus(subscription, new Date());
      const entries: SubscriptionSyncEntry[] = requestsToRefresh.map(({ id }) => ({
        requestId: id,
        subscriptionVersion: subscription.syncVersion,
        subscriptionTier: subscription.tier,
        subscriptionStatus: status,
        availableOfferTiers,
      }));
      const batches: SubscriptionSyncEntry[][] = [];
      for (let index = 0; index < entries.length; index += 100) batches.push(entries.slice(index, index + 100));
      if (batches.length) {
        await tx.iravyaProcurementSyncOutbox.createMany({
          data: batches.map((updates, batchNumber) => ({
            organizationId,
            subscriptionVersion: subscription.syncVersion,
            batchNumber,
            payload: { updates } as Prisma.InputJsonValue,
          })),
        });
      }
      return { subscription, batchCount: batches.length, requestCount: entries.length };
    });
    const riplSync = queued.batchCount
      ? await processSubscriptionSyncOutbox(queued.batchCount, { organizationId, subscriptionVersion: queued.subscription.syncVersion })
      : { attempted: 0, synced: 0, skipped: 0, failed: 0, queued: 0, delivered: 0 };
    riplSync.queued = Math.max(riplSync.queued, queued.batchCount - riplSync.delivered);
    const subscription = queued.subscription;
    return {
      ...subscription,
      riplSync,
    };
  },
};

export function verifyRiplSignature(req: import("express").Request): boolean {
  const secret = process.env.RIPL_PROCUREMENT_WEBHOOK_SECRET;
  const signedReq = req as import("express").Request & { rawBody?: Buffer };
  const timestamp = req.get("x-iravya-timestamp") ?? "";
  const signature = req.get("x-iravya-signature") ?? "";
  const suppliedKey = req.get("idempotency-key") ?? "";
  const timestampNumber = Number(timestamp);
  const rawBody = signedReq.rawBody ?? (req.method === "GET" ? Buffer.alloc(0) : undefined);
  if (!secret || secret.trim().length < 32 || !rawBody || !Number.isSafeInteger(timestampNumber) || Math.abs(Date.now() / 1000 - timestampNumber) > 300) return false;
  if (!suppliedKey || suppliedKey.length > 200 || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(`${timestamp}.${suppliedKey}.${req.method.toUpperCase()}.${req.originalUrl}.${rawBody.toString("utf8")}`).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}

export function verifyRiplUploadSignature(req: import("express").Request, file: Express.Multer.File | undefined): boolean {
  const secret = process.env.RIPL_PROCUREMENT_WEBHOOK_SECRET;
  const timestamp = req.get("x-iravya-timestamp") ?? "";
  const signature = req.get("x-iravya-signature") ?? "";
  const idempotencyKey = req.get("idempotency-key") ?? "";
  const timestampNumber = Number(timestamp);
  if (!secret || secret.trim().length < 32 || !file || !idempotencyKey || idempotencyKey.length > 200 || !Number.isSafeInteger(timestampNumber) || Math.abs(Date.now() / 1000 - timestampNumber) > 300 || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const digest = createHash("sha256").update(file.buffer).digest("hex");
  const expected = createHmac("sha256", secret).update(`${timestamp}.${idempotencyKey}.${req.method.toUpperCase()}.${req.originalUrl}.${digest}`).digest();
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}
