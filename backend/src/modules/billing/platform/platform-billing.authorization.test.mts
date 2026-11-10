import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlatformBillingAdministrator } from "./platform-billing.authorization.mts";

test("only an organization-free Platform Super Admin is authorized for billing price decisions", () => {
  assert.equal(isPlatformBillingAdministrator({ role: "PLATFORM_SUPER_ADMIN", organizationId: null } as never), true);
  assert.equal(isPlatformBillingAdministrator({ role: "PLATFORM_SUPER_ADMIN", organizationId: "tenant-a" } as never), false);
  assert.equal(isPlatformBillingAdministrator({ role: "BUYER", organizationId: "tenant-a" } as never), false);
  assert.equal(isPlatformBillingAdministrator({ role: "VENDOR", organizationId: "tenant-a" } as never), false);
  assert.equal(isPlatformBillingAdministrator(undefined), false);
});
