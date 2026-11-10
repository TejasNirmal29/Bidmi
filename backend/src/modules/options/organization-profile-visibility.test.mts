import assert from "node:assert/strict";
import test from "node:test";
import { organizationProfileForBuyer } from "./organization-profile-visibility.mts";

const profile = { companyName: "Example Ltd", billingEmail: "accounts@example.test" };

test("organization admins can view the billing contact address", () => {
  assert.deepEqual(organizationProfileForBuyer(profile, "PROCUREMENT_ADMIN"), profile);
});

test("non-admin buyers do not receive the billing contact address", () => {
  assert.deepEqual(organizationProfileForBuyer(profile, "PROCUREMENT_STAFF"), { companyName: "Example Ltd" });
  assert.deepEqual(organizationProfileForBuyer(profile, "VIEWER"), { companyName: "Example Ltd" });
});
