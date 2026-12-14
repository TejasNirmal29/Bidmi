import assert from "node:assert/strict";
import test from "node:test";
import { isAvailableWithoutEntitlement } from "./billing-access-route.mts";

test("billing, support feedback POST, and account-security endpoints remain available when entitlement is inactive", () => {
  for (const originalUrl of ["/api/v1/billing/subscription", "/api/v1/billing/checkout", "/api/v1/auth/me", "/api/v1/auth/logout", "/api/v1/auth/mfa/status"]) {
    assert.equal(isAvailableWithoutEntitlement({ originalUrl, method: "GET" }), true, originalUrl);
  }
  assert.equal(isAvailableWithoutEntitlement({ originalUrl: "/api/v1/feedback", method: "POST" }), true);
});

test("tenant product routes and non-POST feedback are denied when an enforced organization lacks entitlement", () => {
  for (const originalUrl of ["/api/v1/bid/rfqs", "/api/v1/auth/buyer-team", "/api/v1/notifications", "/api/v1/billingx/checkout"]) {
    assert.equal(isAvailableWithoutEntitlement({ originalUrl, method: "GET" }), false, originalUrl);
  }
  assert.equal(isAvailableWithoutEntitlement({ originalUrl: "/api/v1/feedback", method: "GET" }), false);
});
