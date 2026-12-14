import test from "node:test";
import assert from "node:assert/strict";
import {
  AssignPlanDto,
  CreateOrganizationDto,
  CreatePlanDto,
  ListOrganizationsQueryDto,
  PlanCodeParamDto,
  UpdateOrganizationDto,
  UpdatePlanDto,
} from "./dto.mts";

test("platform plans allow custom identities and editable names with validated publication and procurement settings", () => {
  const parsed = CreatePlanDto.safeParse({ code: "BASIC", name: "Basic" });
  assert.equal(parsed.success, true);
  assert.equal(CreatePlanDto.safeParse({ code: "PRO_PLUS", name: "Pro Plus" }).success, true);
  assert.equal(CreatePlanDto.safeParse({ code: "FREE", name: "Free", pricing: { interval: "MONTH", amountMinor: 0 } }).success, true);
  assert.equal(CreatePlanDto.safeParse({ code: "BASIC", name: "Basic", pricing: { interval: "MONTH", amountMinor: 99_900, listAmountMinor: 120_000 } }).success, true);
  assert.equal(CreatePlanDto.safeParse({ code: "BASIC", name: "Basic", pricing: { interval: "MONTH", amountMinor: 99_900, listAmountMinor: 120_000, connectToRazorpay: true, razorpayPlanId: "plan_candidate123" } }).success, true);
  assert.equal(CreatePlanDto.safeParse({ code: "FREE", name: "Free", pricing: { interval: "MONTH", amountMinor: 0, razorpayPlanId: "plan_candidate123" } }).success, false);
  assert.equal(CreatePlanDto.safeParse({ code: "BASIC", name: "Basic", pricing: { interval: "YEAR", amountMinor: 99_900, listAmountMinor: 90_000 } }).success, false);
  assert.equal(CreatePlanDto.safeParse({ code: "BASIC", isActive: false }).success, false);
  assert.equal(UpdatePlanDto.safeParse({ name: "Starter", featureRfq: false }).success, true);
  assert.equal(UpdatePlanDto.safeParse({ procurement: { enabled: true, monthlyRequestLimit: 15, catalogIndustries: ["Real Estate", "Real Estate"], allowVendorNameVisibility: false } }).data?.procurement?.catalogIndustries.length, 1);
  assert.equal(UpdatePlanDto.safeParse({ procurement: { enabled: true, monthlyRequestLimit: 0, catalogIndustries: [], allowVendorNameVisibility: false } }).success, false);
  assert.equal(UpdatePlanDto.safeParse({ procurement: { enabled: true, tier: "UNIVERSAL", monthlyRequestLimit: null, catalogIndustries: [], allowVendorNameVisibility: false } }).success, true);
  assert.equal(UpdatePlanDto.safeParse({ procurement: { enabled: true, tier: "UNIVERSAL", monthlyRequestLimit: 50, catalogIndustries: [], allowVendorNameVisibility: false } }).success, false);
  assert.equal(UpdatePlanDto.safeParse({ procurement: { enabled: true, tier: "DIAMOND", monthlyRequestLimit: 50, catalogIndustries: [], allowVendorNameVisibility: false } }).success, false);
  assert.equal(UpdatePlanDto.safeParse({ isActive: false }).success, false);
  assert.equal(PlanCodeParamDto.safeParse({ code: "PRO_PLUS" }).success, true);
  assert.equal(AssignPlanDto.safeParse({ planCode: "PRO_PLUS", reason: "Offline contract approved by finance" }).success, true);
  assert.equal(AssignPlanDto.safeParse({ planCode: "PRO_PLUS" }).success, false);
  assert.equal(UpdateOrganizationDto.safeParse({ planCode: "PRO_PLUS" }).success, false);
  assert.equal(UpdateOrganizationDto.safeParse({ planCode: "PRO_PLUS", planAssignmentReason: "Offline contract approved by finance" }).success, true);
  assert.equal(
    CreatePlanDto.safeParse({ code: "BASIC", maxVendors: 2_147_483_648 }).success,
    false,
  );
});

test("platform organization query validates pagination and trims search", () => {
  assert.deepEqual(
    ListOrganizationsQueryDto.parse({ page: "3", limit: "50", search: "  Iravya  " }),
    { page: 3, limit: 50, search: "Iravya", includeDeleted: false },
  );
  assert.equal(ListOrganizationsQueryDto.safeParse({ limit: "101" }).success, false);
  assert.equal(ListOrganizationsQueryDto.safeParse({ search: "x".repeat(201) }).success, false);
});

test("platform organization DTO rejects blank labels and weak admin passwords", () => {
  const base = {
    name: "Iravya",
    slug: "iravya",
    planCode: "BASIC",
    planAssignmentReason: "Platform-managed organization setup",
    adminName: "Platform Buyer",
    adminEmail: "buyer@example.com",
    adminPassword: "Password123!",
  };
  assert.equal(CreateOrganizationDto.safeParse(base).success, true);
  assert.equal(CreateOrganizationDto.safeParse({ ...base, name: "   " }).success, false);
  assert.equal(CreateOrganizationDto.safeParse({ ...base, adminPassword: "weakpass" }).success, false);
});
