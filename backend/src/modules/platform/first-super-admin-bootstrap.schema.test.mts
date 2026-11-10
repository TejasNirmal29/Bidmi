import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertIsolatedBootstrapRuntime,
  parseBootstrapAuthorization,
  type BootstrapDatabaseIdentity,
} from "./first-super-admin-bootstrap.mts";

const database: BootstrapDatabaseIdentity = {
  host: "127.0.0.1",
  port: 55435,
  name: "bidmi_phase5_ui_9fc8c8ad",
  role: "bidmi_phase14",
  systemIdentifier: "7701228541951836008",
  instanceMarker: "phase14-9234dbdffcb944f991396151bb5df8ca",
};

const approval = {
  version: 1 as const,
  status: "APPROVED" as const,
  scope: "BIDMI_FIRST_PLATFORM_SUPER_ADMIN_BOOTSTRAP" as const,
  authorizationReference: "SYNTHETIC-VALIDATION-ONLY",
  approvedBy: {
    name: "Synthetic Owner",
    email: "owner@example.invalid",
    authority: "PROJECT_OWNER" as const,
  },
  approvedIdentity: {
    name: "Synthetic Platform Admin",
    email: "admin@example.invalid",
  },
  environmentScope: "phase14-local-4a726aa2f6154ddcaa4b4fdcf846ea3b",
  database,
  expiresAt: "2026-12-09T23:59:00+05:30",
};

test("bootstrap schema accepts the exact isolated Phase 14 runtime database and role", () => {
  const parsed = parseBootstrapAuthorization(approval, new Date("2026-11-09T00:00:00+05:30"));
  assert.deepEqual(parsed.database, database);
  assertIsolatedBootstrapRuntime({
    NODE_ENV: "phase14-local",
    DATABASE_URL: "postgresql://bidmi_phase14@127.0.0.1:55435/bidmi_phase5_ui_9fc8c8ad",
    BILLING_CONTROL_ENVIRONMENT: approval.environmentScope,
    BILLING_PROVIDER_MODE: "disabled",
    BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "false",
    BILLING_RAZORPAY_TEST_APPROVED: "false",
    BILLING_RAZORPAY_WEBHOOK_ENABLED: "false",
    BILLING_ENTITLEMENT_BRIDGE_ENABLED: "false",
    BILLING_LIVE_MODE_APPROVED: "false",
  }, parsed, database);
});

test("bootstrap schema still rejects non-disposable database names and roles", () => {
  assert.throws(() => parseBootstrapAuthorization({
    ...approval,
    database: { ...database, name: "bidmi_dev" },
  }, new Date("2026-11-09T00:00:00+05:30")));
  assert.throws(() => parseBootstrapAuthorization({
    ...approval,
    database: { ...database, role: "postgres" },
  }, new Date("2026-11-09T00:00:00+05:30")));
});

test("bootstrap schema does not accept unrecognized approver authority titles", () => {
  assert.throws(() => parseBootstrapAuthorization({
    ...approval,
    approvedBy: { ...approval.approvedBy, authority: "Head of Software" },
  }, new Date("2026-11-09T00:00:00+05:30")));
});
