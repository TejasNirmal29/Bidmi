import assert from "node:assert/strict";
import test from "node:test";
import { resetApiCacheOnAuthContextChange } from "./tenantApiCachePolicy.mjs";

test("tenant billing cache is preserved while authenticated organization is unchanged", () => {
  const cached = { billing: { subscription: "org-a" } };
  const reset = () => { throw new Error("same-tenant cache should not reset"); };
  assert.equal(resetApiCacheOnAuthContextChange({ id: "buyer-a", organizationId: "org-a" }, { id: "buyer-a", organizationId: "org-a" }, cached, reset), cached);
});

test("tenant billing cache is reset when authenticated organization changes", () => {
  const cached = { billing: { subscription: "org-a" } };
  let resetCount = 0;
  const next = resetApiCacheOnAuthContextChange({ id: "buyer-a", organizationId: "org-a" }, { id: "buyer-a", organizationId: "org-b" }, cached, (state) => {
    resetCount += 1;
    assert.equal(state, cached);
    return { billing: null };
  });
  assert.equal(resetCount, 1);
  assert.deepEqual(next, { billing: null });
});

test("tenant cache is reset when authentication moves into or out of an organization", () => {
  const cached = { billing: { subscription: "stale" } };
  const reset = () => ({ billing: null });
  assert.deepEqual(resetApiCacheOnAuthContextChange(null, { id: "buyer-a", organizationId: "org-a" }, cached, reset), { billing: null });
  assert.deepEqual(resetApiCacheOnAuthContextChange({ id: "buyer-a", organizationId: "org-a" }, null, cached, reset), { billing: null });
});

test("tenant-scoped cache is reset when Buyer accounts switch within the same organization", () => {
  const cached = { billing: { subscription: "actor-a" } };
  assert.deepEqual(resetApiCacheOnAuthContextChange(
    { id: "buyer-a", organizationId: "org-a" },
    { id: "buyer-b", organizationId: "org-a" },
    cached,
    () => ({ billing: null }),
  ), { billing: null });
});
