import assert from "node:assert/strict";
import { test } from "node:test";
import { AUDIT } from "../../../constants/main.mts";
import {
  DEFAULT_ANNUAL_PLAN_REQUEST_RECIPIENTS,
  AnnualPlanRequestError,
  AnnualPlanRequestService,
  resolveAnnualPlanRequestRecipients,
} from "./annual-plan-request.service.mts";

const ORG_ID = "01900000-0000-7000-8000-000000000010";
const USER_ID = "01900000-0000-7000-8000-000000000020";
const ADMIN_ID = "01900000-0000-7000-8000-000000000030";
const REQUEST_ID = "01900000-0000-7000-8000-000000000040";
const PLAN_PRICE_ID = "01900000-0000-7000-8000-000000000050";

test("createRequest persists request, logs audit, and enqueues emails to both recipients", async () => {
  const enqueued: Array<{ recipient: string; template: string; payload: Record<string, unknown> }> = [];
  const audits: Array<{ action: string; entityId: string; organizationId: string | null }> = [];
  let createdData: Record<string, unknown> | null = null;

  const mockDb = {
    organization: {
      findFirst: async () => ({ id: ORG_ID, name: "Apex Procurement Pvt Ltd" }),
    },
    user: {
      findUnique: async () => ({ id: USER_ID, name: "Apex Admin", email: "apex@example.test" }),
    },
    planPrice: {
      findFirst: async () => ({ id: PLAN_PRICE_ID, amountMinor: 67_258_655, currency: "INR" }),
    },
    annualPlanRequest: {
      findFirst: async () => null,
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        annualPlanRequest: {
          create: async ({ data }: { data: Record<string, unknown> }) => {
            createdData = data;
            return {
              id: REQUEST_ID,
              planCode: data.planCode,
              interval: data.interval,
              amountMinor: data.amountMinor,
              note: data.note,
              status: "PENDING",
              createdAt: new Date("2026-12-15T10:00:00Z"),
            };
          },
        },
      };
      return fn(tx);
    },
  } as any;

  const service = new AnnualPlanRequestService({
    db: mockDb,
    env: { ANNUAL_PLAN_REQUEST_RECIPIENTS: "rupesh.iravya@gmail.com" },
    enqueue: async (_tx, input) => {
      enqueued.push({
        recipient: input.recipient,
        template: input.template,
        payload: input.payload,
      });
      return { created: true };
    },
    auditLog: async (entry) => {
      audits.push({
        action: entry.action,
        entityId: entry.entityId,
        organizationId: entry.organizationId ?? null,
      });
    },
  });

  const result = await service.createRequest({
    organizationId: ORG_ID,
    actorUserId: USER_ID,
    planCode: "BUSINESS",
    note: "GSTIN: 27ABCDE1234F1Z5",
  });

  assert.equal(result.id, REQUEST_ID);
  assert.equal(result.status, "PENDING");
  assert.equal(createdData?.["amountMinor"], 67_258_655);
  assert.deepEqual(
    enqueued.map((e) => e.recipient),
    ["rupesh.iravya@gmail.com"],
  );
  assert.deepEqual(resolveAnnualPlanRequestRecipients({}), [...DEFAULT_ANNUAL_PLAN_REQUEST_RECIPIENTS]);
  assert.ok(enqueued.every((e) => e.template === "ANNUAL_PLAN_REQUEST"));
  assert.equal(audits.length, 1);
  assert.equal(audits[0]?.action, AUDIT.ANNUAL_PLAN_REQUESTED);
  assert.equal(audits[0]?.entityId, REQUEST_ID);
});

test("createRequest rejects duplicate pending request for same organization and plan", async () => {
  const mockDb = {
    organization: { findFirst: async () => ({ id: ORG_ID, name: "Apex Procurement Pvt Ltd" }) },
    user: { findUnique: async () => ({ id: USER_ID, name: "Apex Admin", email: "apex@example.test" }) },
    planPrice: { findFirst: async () => ({ id: PLAN_PRICE_ID, amountMinor: 134_518_655, currency: "INR" }) },
    annualPlanRequest: { findFirst: async () => ({ id: REQUEST_ID }) },
  } as any;

  const service = new AnnualPlanRequestService({ db: mockDb });
  await assert.rejects(
    service.createRequest({
      organizationId: ORG_ID,
      actorUserId: USER_ID,
      planCode: "ENTERPRISE",
    }),
    (err: unknown) => err instanceof AnnualPlanRequestError && err.statusCode === 409,
  );
});

test("fulfillRequest assigns organization plan, updates status to FULFILLED, and logs audit", async () => {
  const assignments: Array<{ organizationId: string; planCode: string; accessUntil: string | null | undefined; reason: string }> = [];
  const audits: Array<{ action: string; entityId: string }> = [];
  let currentStatus: "PENDING" | "FULFILLED" = "PENDING";

  const mockDb = {
    annualPlanRequest: {
      findUnique: async () => ({
        id: REQUEST_ID,
        organizationId: ORG_ID,
        planCode: "BUSINESS",
        interval: "YEAR",
        amountMinor: 67_258_655,
        status: currentStatus,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        currentStatus = "FULFILLED";
        return {
          id: REQUEST_ID,
          organizationId: ORG_ID,
          planCode: "BUSINESS",
          interval: "YEAR",
          amountMinor: 67_258_655,
          status: data.status,
          fulfilledAt: data.fulfilledAt,
          fulfillmentReason: data.fulfillmentReason,
        };
      },
    },
    planPrice: {
      findFirst: async () => ({ id: PLAN_PRICE_ID }),
    },
  } as any;

  const service = new AnnualPlanRequestService({
    db: mockDb,
    assignOrgPlan: async (organizationId, planCode, planPriceId, accessUntil, reason) => {
      assert.equal(planPriceId, null);
      assignments.push({ organizationId, planCode, accessUntil, reason });
    },
    auditLog: async (entry) => {
      audits.push({ action: entry.action, entityId: entry.entityId });
    },
  });

  const actor = { sub: ADMIN_ID, role: "PLATFORM_SUPER_ADMIN" } as any;
  const fulfilled = await service.fulfillRequest({
    requestId: REQUEST_ID,
    actor,
    reason: "NEFT payment received against Invoice #INV-2026-001",
    platformAccessUntil: "2027-12-15",
  });

  assert.equal(fulfilled.status, "FULFILLED");
  assert.equal(assignments.length, 1);
  assert.deepEqual(assignments[0], {
    organizationId: ORG_ID,
    planCode: "BUSINESS",
    accessUntil: "2027-12-15",
    reason: "NEFT payment received against Invoice #INV-2026-001",
  });
  assert.equal(audits[0]?.action, AUDIT.ANNUAL_PLAN_REQUEST_FULFILLED);

  await assert.rejects(
    service.fulfillRequest({
      requestId: REQUEST_ID,
      actor,
      reason: "Duplicate attempt",
    }),
    (err: unknown) => err instanceof AnnualPlanRequestError && err.statusCode === 409,
  );
});

test("cancelRequest marks pending request CANCELLED, logs audit, and rejects non-pending requests", async () => {
  const audits: Array<{ action: string; entityId: string }> = [];
  let currentStatus: "PENDING" | "CANCELLED" = "PENDING";

  const mockDb = {
    annualPlanRequest: {
      findUnique: async () => ({
        id: REQUEST_ID,
        organizationId: ORG_ID,
        planCode: "ENTERPRISE",
        interval: "YEAR",
        amountMinor: 134_518_655,
        status: currentStatus,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        currentStatus = "CANCELLED";
        return {
          id: REQUEST_ID,
          organizationId: ORG_ID,
          planCode: "ENTERPRISE",
          interval: "YEAR",
          amountMinor: 134_518_655,
          status: data.status,
          fulfilledAt: data.fulfilledAt,
          fulfillmentReason: data.fulfillmentReason,
        };
      },
    },
  } as any;

  const service = new AnnualPlanRequestService({
    db: mockDb,
    auditLog: async (entry) => {
      audits.push({ action: entry.action, entityId: entry.entityId });
    },
  });

  const actor = { sub: ADMIN_ID, role: "PLATFORM_SUPER_ADMIN" } as any;
  const cancelled = await service.cancelRequest({
    requestId: REQUEST_ID,
    actor,
    reason: "Customer chose monthly billing instead",
  });

  assert.equal(cancelled.status, "CANCELLED");
  assert.equal(cancelled.fulfillmentReason, "Customer chose monthly billing instead");
  assert.equal(audits[0]?.action, AUDIT.ANNUAL_PLAN_REQUEST_CANCELLED);

  await assert.rejects(
    service.cancelRequest({
      requestId: REQUEST_ID,
      actor,
      reason: "Duplicate cancel attempt",
    }),
    (err: unknown) => err instanceof AnnualPlanRequestError && err.statusCode === 409,
  );
});
