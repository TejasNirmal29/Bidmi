import assert from "node:assert/strict";
import test from "node:test";
import { isSupportedSameIntervalUpgrade, isUpgradeDemonstrationApiEnabled } from "./buyer-upgrade-demonstration.service.mts";

const safe = {
  NODE_ENV: "test",
  BILLING_MODE: "test",
  BIDMI_AUTOMATIC_UPGRADE_DEMO_API_ENABLED: "true",
  BIDMI_UPGRADE_DEMO_DATABASE_CONFIRMED: "DISPOSABLE_POSTGRES_ONLY",
  BILLING_PLAN_CHANGE_EXECUTION_ENABLED: "false",
  DATABASE_URL: "postgresql://test:test@127.0.0.1:5432/bidmi_test_upgrade_123",
} as NodeJS.ProcessEnv;

test("demonstration API requires an explicit flag, loopback disposable database and disabled execution", () => {
  assert.equal(isUpgradeDemonstrationApiEnabled(safe), true);
  assert.equal(isUpgradeDemonstrationApiEnabled({ ...safe, NODE_ENV: "production" }), false);
  assert.equal(isUpgradeDemonstrationApiEnabled({ ...safe, BILLING_MODE: "live" }), false);
  assert.equal(isUpgradeDemonstrationApiEnabled({ ...safe, BILLING_PLAN_CHANGE_EXECUTION_ENABLED: "true" }), false);
  assert.equal(isUpgradeDemonstrationApiEnabled({ ...safe, DATABASE_URL: "postgresql://test:test@billing-db:5432/bidmi_prod" }), false);
  assert.equal(isUpgradeDemonstrationApiEnabled({ ...safe, BIDMI_UPGRADE_DEMO_DATABASE_CONFIRMED: undefined }), false);
});

test("only the three approved upward transitions are eligible and billing intervals must match", () => {
  for (const interval of ["MONTH", "YEAR"]) {
    assert.equal(isSupportedSameIntervalUpgrade("BASIC", "BUSINESS", interval, interval), true);
    assert.equal(isSupportedSameIntervalUpgrade("BASIC", "ENTERPRISE", interval, interval), true);
    assert.equal(isSupportedSameIntervalUpgrade("BUSINESS", "ENTERPRISE", interval, interval), true);
  }
  assert.equal(isSupportedSameIntervalUpgrade("BUSINESS", "BASIC", "MONTH", "MONTH"), false);
  assert.equal(isSupportedSameIntervalUpgrade("ENTERPRISE", "BUSINESS", "YEAR", "YEAR"), false);
  assert.equal(isSupportedSameIntervalUpgrade("BASIC", "BUSINESS", "MONTH", "YEAR"), false);
  assert.equal(isSupportedSameIntervalUpgrade("BASIC", "BASIC", "MONTH", "MONTH"), false);
});
