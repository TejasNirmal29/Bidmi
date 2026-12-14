import test from "node:test";
import assert from "node:assert/strict";
import { CUSTOMER_PLAN_FEATURE_DEFS, formatCustomerPlanLimit, formatStorageFromMb, getCustomerPlanPolicy, isCustomerPlanFeatureIncluded, planFeatureBullets } from "./planFeatures.js";

test("customer plan bullets show approved allowances and omit retired limits", () => {
  const bullets = planFeatureBullets({
    code: "BASIC",
    limits: { maxEmployees: 50, maxSuperAdmins: 10, monthlyBidLimit: 15, storageMb: 51200 },
    supportTier: "8x5",
    procurement: { monthlyRequestLimit: 15 },
    features: {
      featureEmailNotifications: true,
      featureRbac: true,
      featureVendorPortal: true,
    },
    storageMb: 51200,
  });

  assert.ok(bullets.includes("Vendor Portal"));
  assert.ok(!bullets.some((item) => item.includes("Email Notifications")));
  assert.ok(!bullets.some((item) => item.includes("RBAC")));
  assert.ok(bullets.includes("Vendors: Unlimited"));
  assert.ok(bullets.includes("Super Admins: 1"));
  assert.ok(bullets.includes("Employees: 2"));
  assert.ok(bullets.includes("Published Buyer RFQs per month: 250"));
  assert.ok(bullets.includes("Iravya Procurement: Unlimited"));
  assert.ok(!bullets.some((item) => /Support|Storage|Silver|15/.test(item)));
});

test("storage display keeps unlimited and bounded values distinct", () => {
  assert.equal(formatStorageFromMb(null), "Unlimited Secure Storage");
  assert.equal(formatStorageFromMb(51200), "50 GB Secure Storage");
});

test("current Basic and Business plan display uses approved quotas and stored feature flags", () => {
  const basic = getCustomerPlanPolicy({
    code: "BASIC",
    limits: { maxEmployees: 99, storageMb: 51200 },
    procurement: { monthlyRequestLimit: 15 },
    features: { featurePurchaseOrders: false, featureRfq: true },
  });
  const business = getCustomerPlanPolicy({
    code: "BUSINESS",
    limits: { maxSuperAdmins: 99, monthlyBidLimit: 25 },
    features: { featurePurchaseOrders: true },
  });

  assert.deepEqual(basic.limits, { maxVendors: null, maxSuperAdmins: 1, maxEmployees: 2, monthlyBidLimit: 250, storageMb: null });
  assert.deepEqual(business.limits, { maxVendors: null, maxSuperAdmins: 2, maxEmployees: 5, monthlyBidLimit: 500, storageMb: null });
  assert.equal(basic.procurement.unlimited, true);
  assert.equal(business.procurement.unlimited, true);
  assert.equal(isCustomerPlanFeatureIncluded(basic, "featurePurchaseOrders"), false);
  assert.equal(isCustomerPlanFeatureIncluded(basic, "featureRfq"), true);
  assert.equal(isCustomerPlanFeatureIncluded(business, "featurePurchaseOrders"), true);
  assert.equal(isCustomerPlanFeatureIncluded(business, "featureAuditLogs"), false);
});

test("Enterprise keeps configured limits but does not offer White Label", () => {
  const enterprise = getCustomerPlanPolicy({ code: "ENTERPRISE", limits: { maxEmployees: 40, maxSuperAdmins: 8 }, features: { featureWhiteLabel: true } });
  const basic = getCustomerPlanPolicy({ code: "BASIC", features: { featureWhiteLabel: true } });

  assert.equal(enterprise.limits.maxEmployees, 40);
  assert.equal(enterprise.limits.maxSuperAdmins, 8);
  assert.equal(enterprise.limits.monthlyBidLimit, null);
  assert.equal(isCustomerPlanFeatureIncluded(enterprise, "featureWhiteLabel"), false);
  assert.equal(isCustomerPlanFeatureIncluded(basic, "featureWhiteLabel"), false);
  assert.ok(!CUSTOMER_PLAN_FEATURE_DEFS.some(({ key }) => key === "featureWhiteLabel"));
  assert.equal(formatCustomerPlanLimit({ code: "ENTERPRISE", limits: { maxEmployees: null } }, "maxEmployees"), "Custom limit required");
});
