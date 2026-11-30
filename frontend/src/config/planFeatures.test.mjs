import test from "node:test";
import assert from "node:assert/strict";
import { formatStorageFromMb, planFeatureBullets } from "./planFeatures.js";

test("customer plan bullets omit reserved email and RBAC flags", () => {
  const bullets = planFeatureBullets({
    featureEmailNotifications: true,
    featureRbac: true,
    featureVendorPortal: true,
    storageMb: 51200,
  });

  assert.ok(bullets.includes("Vendor Portal"));
  assert.ok(!bullets.some((item) => item.includes("Email Notifications")));
  assert.ok(!bullets.some((item) => item.includes("RBAC")));
});

test("storage display keeps unlimited and bounded values distinct", () => {
  assert.equal(formatStorageFromMb(null), "Unlimited Secure Storage");
  assert.equal(formatStorageFromMb(51200), "50 GB Secure Storage");
});
