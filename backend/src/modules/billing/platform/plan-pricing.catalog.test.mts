import assert from "node:assert/strict";
import test from "node:test";
import { ConfigurePlanPriceDto } from "./plan-pricing.dto.mts";
import { PlanPricingConflictError, PlatformPlanPricingService } from "./plan-pricing.service.mts";

function setup(provider?: Record<string, unknown>) {
  const calls: Array<{ type: string; payload?: unknown }> = [];
  const repository = {
    withCatalogPriceConfigurationLock: async (_code: string, _interval: string, operation: () => Promise<unknown>) => operation(),
    prepareCatalogPriceVersion: async (input: Record<string, unknown>) => {
      calls.push({ type: "prepare", payload: input });
      return { priceId: "price-version-1", version: 2, planId: "plan-db-id", planName: "Custom plan", alreadyConfigured: false };
    },
    activateCatalogPriceVersion: async (input: Record<string, unknown>) => {
      calls.push({ type: "activate", payload: input });
      return { ...input, status: "ACTIVE" };
    },
    retireCatalogPrice: async (code: string, interval: string) => {
      calls.push({ type: "retire", payload: { code, interval } });
      return { planCode: code, interval, retired: true };
    },
  };
  return {
    service: new PlatformPlanPricingService(repository as never),
    calls,
    provider: provider as never,
  };
}

test("catalog DTO accepts a zero-price unlinked plan and rejects linking zero to Razorpay", () => {
  assert.equal(ConfigurePlanPriceDto.safeParse({
    planCode: "COMMUNITY", interval: "MONTH", amountMinor: 0, connectToRazorpay: false,
  }).success, true);
  assert.equal(ConfigurePlanPriceDto.safeParse({
    planCode: "COMMUNITY", interval: "MONTH", amountMinor: 0, connectToRazorpay: true,
  }).success, false);
});

test("direct catalog price can be removed without deleting its version history", async () => {
  const { service, calls } = setup();
  const result = await service.configureCatalogPrice({
    planCode: "COMMUNITY", interval: "MONTH", amountMinor: null, connectToRazorpay: false,
  }, { userId: "platform-admin" });
  assert.deepEqual(result, { planCode: "COMMUNITY", interval: "MONTH", retired: true });
  assert.deepEqual(calls, [{ type: "retire", payload: { code: "COMMUNITY", interval: "MONTH" } }]);
});

test("connected annual catalog price creates and activates a matching yearly Razorpay plan", async () => {
  let createdInput: Record<string, unknown> | undefined;
  const { service, calls, provider } = setup({
    findPlanByPriceVersion: async () => null,
    createPlan: async (input: Record<string, unknown>) => {
      createdInput = input;
      return { id: "plan_yearly_1", amount: 250_000, currency: "INR", period: "yearly", interval: 1 };
    },
  });
  const result = await service.configureCatalogPrice({
    planCode: "COMMUNITY", interval: "YEAR", amountMinor: 250_000, connectToRazorpay: true,
  }, { userId: "platform-admin" }, {}, provider);
  assert.equal(createdInput?.period, "yearly");
  assert.equal(createdInput?.idempotencyKey, "price-version-1");
  assert.equal(calls.at(-1)?.type, "activate");
  assert.equal((calls.at(-1)?.payload as { razorpayPlanId: string }).razorpayPlanId, "plan_yearly_1");
  assert.equal((result as { status: string }).status, "ACTIVE");
});

test("a linked Razorpay plan with a different price is rejected and never activated", async () => {
  const { service, calls, provider } = setup({
    fetchPlan: async () => ({ id: "plan_wrong_price", item: { amount: 99_000, currency: "INR" }, period: "monthly", interval: 1 }),
  });
  await assert.rejects(service.configureCatalogPrice({
    planCode: "COMMUNITY", interval: "MONTH", amountMinor: 125_000, connectToRazorpay: true, razorpayPlanId: "plan_wrong_price",
  }, { userId: "platform-admin" }, {}, provider), PlanPricingConflictError);
  assert.equal(calls.some((call) => call.type === "activate"), false);
});
