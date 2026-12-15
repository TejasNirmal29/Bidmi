import { z } from "zod";
import { prismaUnscoped } from "@/lib/prisma.mts";
import { AUDIT } from "@/constants/main.mts";
import AuditService from "@/utils/audit.service.mts";
import { enqueueEmail, processEmailOutboxBatch } from "@/modules/notification/email-outbox.mts";
import { createEmailOutboxTransport } from "@/modules/notification/email-outbox-transport.mts";
import MailService from "@/utils/mailer.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";

export const DEFAULT_ANNUAL_PLAN_REQUEST_RECIPIENTS = [
  "bhakti.mane@raccainfotech.com",
  "khyati@raccainfotech.com",
] as const;

const recipientEmailSchema = z.string().trim().email().max(254).transform((v) => v.toLowerCase());

export function resolveAnnualPlanRequestRecipients(env: NodeJS.ProcessEnv = process.env): string[] {
  const raw = env.ANNUAL_PLAN_REQUEST_RECIPIENTS?.trim();
  if (!raw) return [...DEFAULT_ANNUAL_PLAN_REQUEST_RECIPIENTS];
  const parsed = raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => recipientEmailSchema.parse(entry));
  const unique = Array.from(new Set(parsed));
  return unique.length > 0 ? unique : [...DEFAULT_ANNUAL_PLAN_REQUEST_RECIPIENTS];
}

export const RAZORPAY_MAX_TRANSACTION_MINOR = 50_000_000; // ₹5,00,000.00 in paise

export const CreateAnnualPlanRequestDto = z.object({
  planCode: z.enum(["BUSINESS", "ENTERPRISE"]),
  note: z.string().trim().max(500).optional(),
});

export const FulfillAnnualPlanRequestDto = z.object({
  reason: z.string().trim().min(10, "Reason must be at least 10 characters").max(500),
  platformAccessUntil: z.string().trim().optional().nullable(),
  forcePlanOverride: z.boolean().optional(),
});

export const CancelAnnualPlanRequestDto = z.object({
  reason: z.string().trim().min(10, "Reason must be at least 10 characters").max(500),
});

export const AnnualPlanRequestIdParams = z.object({
  id: z.string().uuid(),
});

export class AnnualPlanRequestError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "AnnualPlanRequestError";
  }
}

function formatInrLabel(amountMinor: number): string {
  const rupees = amountMinor / 100;
  return `INR ${rupees.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function platformRequestsUrl(): string {
  const base = process.env.FRONTEND_URL?.trim() || "http://localhost:5173";
  return `${base.replace(/\/$/, "")}/platform/companies`;
}

export interface AnnualPlanRequestDeps {
  db?: typeof prismaUnscoped;
  enqueue?: typeof enqueueEmail;
  auditLog?: typeof AuditService.log;
  env?: NodeJS.ProcessEnv;
  dispatchOutbox?: (idempotencyKeys: readonly string[]) => Promise<void>;
  assignOrgPlan?: (
    organizationId: string,
    planCode: string,
    planPriceId: string | null | undefined,
    platformAccessUntil: string | null | undefined,
    reason: string,
    forcePlanOverride: boolean | undefined,
    actor: JWTPayload,
    ip?: string,
  ) => Promise<unknown>;
}

export class AnnualPlanRequestService {
  private readonly db: typeof prismaUnscoped;
  private readonly enqueue: typeof enqueueEmail;
  private readonly auditLog: typeof AuditService.log;
  private readonly env: NodeJS.ProcessEnv;
  private readonly dispatchOutbox?: (idempotencyKeys: readonly string[]) => Promise<void>;
  private readonly assignOrgPlan?: AnnualPlanRequestDeps["assignOrgPlan"];

  constructor(deps: AnnualPlanRequestDeps = {}) {
    this.db = deps.db ?? prismaUnscoped;
    this.enqueue = deps.enqueue ?? enqueueEmail;
    this.auditLog = deps.auditLog ?? AuditService.log;
    this.env = deps.env ?? process.env;
    this.dispatchOutbox = deps.dispatchOutbox ?? (deps.db ? undefined : async (idempotencyKeys) => {
      await processEmailOutboxBatch(
        createEmailOutboxTransport(MailService),
        10,
        this.db,
        { idempotencyKeys },
      );
    });
    this.assignOrgPlan = deps.assignOrgPlan;
  }

  async listOrganizationRequests(organizationId: string) {
    return this.db.annualPlanRequest.findMany({
      where: { organizationId },
      orderBy: [{ createdAt: "desc" }],
      take: 25,
      select: {
        id: true,
        planCode: true,
        interval: true,
        amountMinor: true,
        note: true,
        status: true,
        fulfillmentReason: true,
        fulfilledAt: true,
        createdAt: true,
      },
    });
  }

  async createRequest(input: {
    organizationId: string;
    actorUserId: string;
    planCode: "BUSINESS" | "ENTERPRISE";
    note?: string;
    ipAddress?: string;
  }) {
    const [org, requester, planPrice, existingPending] = await Promise.all([
      this.db.organization.findFirst({
        where: { id: input.organizationId, deletedAt: null },
        select: { id: true, name: true },
      }),
      this.db.user.findUnique({
        where: { id: input.actorUserId },
        select: { id: true, name: true, email: true },
      }),
      this.db.planPrice.findFirst({
        where: {
          plan: { code: input.planCode },
          interval: "YEAR",
          isApproved: true,
          effectiveUntil: null,
        },
        orderBy: [{ version: "desc" }],
        select: { id: true, amountMinor: true, currency: true },
      }),
      this.db.annualPlanRequest.findFirst({
        where: {
          organizationId: input.organizationId,
          planCode: input.planCode,
          status: "PENDING",
        },
        select: { id: true },
      }),
    ]);

    if (!org) throw new AnnualPlanRequestError(404, "Organization not found");
    if (!requester) throw new AnnualPlanRequestError(404, "User not found");
    const amountMinor = planPrice?.amountMinor;
    if (!planPrice || amountMinor == null || amountMinor <= RAZORPAY_MAX_TRANSACTION_MINOR) {
      throw new AnnualPlanRequestError(
        409,
        "Selected annual plan is not configured for invoice-only annual requests",
      );
    }
    if (existingPending) {
      throw new AnnualPlanRequestError(
        409,
        `An annual invoice request for ${input.planCode} is already pending.`,
      );
    }

    const cleanNote = input.note?.trim() ? input.note.trim() : null;
    const submittedAt = new Date().toISOString();
    const amountLabel = formatInrLabel(amountMinor);
    const platformUrl = platformRequestsUrl();
    const recipients = resolveAnnualPlanRequestRecipients(this.env);

    let created: {
      id: string;
      planCode: string;
      interval: "MONTH" | "YEAR";
      amountMinor: number;
      note: string | null;
      status: "PENDING" | "FULFILLED" | "CANCELLED";
      createdAt: Date;
    };
    try {
      created = await this.db.$transaction(async (tx) => {
        const record = await tx.annualPlanRequest.create({
          data: {
            organizationId: org.id,
            requestedByUserId: requester.id,
            planCode: input.planCode,
            interval: "YEAR",
            amountMinor,
            note: cleanNote,
            status: "PENDING",
          },
          select: {
            id: true,
            planCode: true,
            interval: true,
            amountMinor: true,
            note: true,
            status: true,
            createdAt: true,
          },
        });

        for (const recipient of recipients) {
          await this.enqueue(tx, {
            recipient,
            template: "ANNUAL_PLAN_REQUEST",
            organizationId: org.id,
            idempotencyKey: `annual-plan-request:${record.id}:${recipient}`,
            payload: {
              requestId: record.id,
              organizationName: org.name,
              requesterName: requester.name,
              requesterEmail: requester.email,
              planCode: input.planCode,
              interval: "YEAR",
              amountLabel,
              note: cleanNote,
              platformUrl,
              submittedAt,
            },
          });
        }

        return record;
      });
    } catch (error: unknown) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "P2002"
      ) {
        throw new AnnualPlanRequestError(
          409,
          `An annual invoice request for ${input.planCode} is already pending.`,
        );
      }
      throw error;
    }

    await this.auditLog({
      action: AUDIT.ANNUAL_PLAN_REQUESTED,
      entityType: "AnnualPlanRequest",
      entityId: created.id,
      performedByUserId: requester.id,
      organizationId: org.id,
      description: `Annual ${input.planCode} plan invoice requested (${amountLabel})`,
      changePayload: {
        planCode: input.planCode,
        interval: "YEAR",
        amountMinor,
        note: cleanNote,
        recipients,
      },
      ipAddress: input.ipAddress,
    });

    if (this.dispatchOutbox) {
      const keys = recipients.map((recipient) => `annual-plan-request:${created.id}:${recipient}`);
      void this.dispatchOutbox(keys).catch(() => {});
    }

    return created;
  }

  async listPlatformRequests(status?: "PENDING" | "FULFILLED" | "CANCELLED") {
    return this.db.annualPlanRequest.findMany({
      where: status ? { status } : undefined,
      orderBy: [{ createdAt: "desc" }],
      take: 100,
      select: {
        id: true,
        planCode: true,
        interval: true,
        amountMinor: true,
        note: true,
        status: true,
        fulfillmentReason: true,
        fulfilledAt: true,
        createdAt: true,
        organization: {
          select: { id: true, name: true, slug: true, status: true },
        },
        requestedBy: {
          select: { id: true, name: true, email: true },
        },
        fulfilledBy: {
          select: { id: true, name: true, email: true },
        },
      },
    });
  }

  async fulfillRequest(input: {
    requestId: string;
    actor: JWTPayload;
    reason: string;
    platformAccessUntil?: string | null;
    forcePlanOverride?: boolean;
    ipAddress?: string;
  }) {
    const request = await this.db.annualPlanRequest.findUnique({
      where: { id: input.requestId },
      select: {
        id: true,
        organizationId: true,
        planCode: true,
        interval: true,
        amountMinor: true,
        status: true,
      },
    });
    if (!request) throw new AnnualPlanRequestError(404, "Annual plan request not found");
    if (request.status !== "PENDING") {
      throw new AnnualPlanRequestError(409, "Annual plan request has already been processed");
    }

    if (this.assignOrgPlan) {
      // Offline annual invoice requests are platform-managed (not Razorpay checkout),
      // so pass planPriceId: null to allow a manual platformAccessUntil end date.
      await this.assignOrgPlan(
        request.organizationId,
        request.planCode,
        null,
        input.platformAccessUntil ?? null,
        input.reason.trim(),
        input.forcePlanOverride ?? true,
        input.actor,
        input.ipAddress,
      );
    }

    const updated = await this.db.annualPlanRequest.update({
      where: { id: request.id },
      data: {
        status: "FULFILLED",
        fulfilledByUserId: input.actor.sub,
        fulfilledAt: new Date(),
        fulfillmentReason: input.reason.trim(),
      },
      select: {
        id: true,
        organizationId: true,
        planCode: true,
        interval: true,
        amountMinor: true,
        status: true,
        fulfilledAt: true,
        fulfillmentReason: true,
      },
    });

    await this.auditLog({
      action: AUDIT.ANNUAL_PLAN_REQUEST_FULFILLED,
      entityType: "AnnualPlanRequest",
      entityId: request.id,
      performedByUserId: input.actor.sub,
      organizationId: request.organizationId,
      description: `Fulfilled annual ${request.planCode} plan request: ${input.reason.trim()}`,
      changePayload: {
        planCode: request.planCode,
        planPriceId: null,
        platformAccessUntil: input.platformAccessUntil ?? null,
        reason: input.reason.trim(),
      },
      ipAddress: input.ipAddress,
    });

    return updated;
  }

  async cancelRequest(input: {
    requestId: string;
    actor: JWTPayload;
    reason: string;
    ipAddress?: string;
  }) {
    const request = await this.db.annualPlanRequest.findUnique({
      where: { id: input.requestId },
      select: {
        id: true,
        organizationId: true,
        planCode: true,
        interval: true,
        amountMinor: true,
        status: true,
      },
    });
    if (!request) throw new AnnualPlanRequestError(404, "Annual plan request not found");
    if (request.status !== "PENDING") {
      throw new AnnualPlanRequestError(409, "Only pending annual plan requests can be cancelled");
    }

    const cleanReason = input.reason.trim();
    const updated = await this.db.annualPlanRequest.update({
      where: { id: request.id },
      data: {
        status: "CANCELLED",
        fulfilledByUserId: input.actor.sub,
        fulfilledAt: new Date(),
        fulfillmentReason: cleanReason,
      },
      select: {
        id: true,
        organizationId: true,
        planCode: true,
        interval: true,
        amountMinor: true,
        status: true,
        fulfilledAt: true,
        fulfillmentReason: true,
      },
    });

    await this.auditLog({
      action: AUDIT.ANNUAL_PLAN_REQUEST_CANCELLED,
      entityType: "AnnualPlanRequest",
      entityId: request.id,
      performedByUserId: input.actor.sub,
      organizationId: request.organizationId,
      description: `Cancelled annual ${request.planCode} plan request: ${cleanReason}`,
      changePayload: {
        planCode: request.planCode,
        reason: cleanReason,
      },
      ipAddress: input.ipAddress,
    });

    return updated;
  }
}
