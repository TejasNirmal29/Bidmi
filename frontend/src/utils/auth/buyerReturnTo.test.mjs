import assert from "node:assert/strict";
import { test } from "node:test";
import { buyerReturnToFromLoginSearch, sanitizeBuyerReturnTo } from "./buyerReturnTo.mjs";

test("selected plan return target is preserved as a safe Buyer billing route", () => {
  assert.equal(sanitizeBuyerReturnTo("/buyer/billing?planCode=business&interval=YEAR&organizationId=attacker"), "/buyer/billing?planCode=BUSINESS&interval=YEAR");
  assert.equal(buyerReturnToFromLoginSearch("?returnTo=%2Fbuyer%2Fbilling%3FplanCode%3DENTERPRISE%26interval%3DMONTH"), "/buyer/billing?planCode=ENTERPRISE&interval=MONTH");
});

test("return target rejects external, non-Buyer, malformed and unsafe paths", () => {
  for (const value of ["https://evil.invalid/buyer/billing", "//evil.invalid/buyer/billing", "/platform/billing", "/buyer/\\\\evil", "javascript:alert(1)"]) {
    assert.equal(sanitizeBuyerReturnTo(value), null, value);
  }
  assert.equal(buyerReturnToFromLoginSearch("?planCode=bad%2Fcode&interval=MONTH"), null);
});

test("unknown billing query parameters and unsupported intervals are discarded", () => {
  assert.equal(sanitizeBuyerReturnTo("/buyer/billing?planCode=BASIC&interval=WEEKLY&returnTo=https%3A%2F%2Fevil.invalid"), "/buyer/billing?planCode=BASIC");
});
