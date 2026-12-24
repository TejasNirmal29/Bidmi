import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createTestChildEnvironment, isAllowedTestNetworkHost, isTestLoopbackHost, parseNetworkAllowlist, validateTestTargetConfig } from "./isolation-policy.mjs";

const validConfig = {
  NODE_ENV: "test",
  BIDMI_TEST_TARGET_KIND: "DISPOSABLE_POSTGRES_CLUSTER",
  BIDMI_TEST_DATABASE_URL: "postgresql://bidmi_test_runner@127.0.0.1:55491/bidmi_test_phase10",
  BIDMI_TEST_EXPECTED_DATABASE: "bidmi_test_phase10",
  BIDMI_TEST_EXPECTED_USER: "bidmi_test_runner",
  BIDMI_TEST_EXPECTED_PORT: "55491",
  BIDMI_TEST_EXPECTED_SYSTEM_ID: "8675309000012345678",
  BIDMI_TEST_INSTANCE_ID: "phase10-01234567-89ab-cdef-0123-456789abcdef",
};

test("accepts only an explicit synthetic identity on a loopback high port", () => {
  const target = validateTestTargetConfig(validConfig);
  assert.equal(target.port, 55491);
});

test("rejects development defaults and non-loopback targets", () => {
  assert.throws(() => validateTestTargetConfig({ ...validConfig, NODE_ENV: "development" }), /exactly test/);
  assert.throws(() => validateTestTargetConfig({ ...validConfig, BIDMI_TEST_DATABASE_URL: "postgresql://user:pass@db.example.com:55491/bidmi_test_phase10" }), /numeric loopback/);
  assert.throws(() => validateTestTargetConfig({ ...validConfig, BIDMI_TEST_DATABASE_URL: "postgresql://bidmi_test_runner:synthetic@127.0.0.1:5432/bidmi_test_phase10", BIDMI_TEST_EXPECTED_PORT: "5432" }), /high port/);
  assert.throws(() => validateTestTargetConfig({ ...validConfig, BIDMI_TEST_DATABASE_URL: "postgresql://bidmi_test_runner:real-secret@127.0.0.1:55491/bidmi_test_phase10" }), /passwordless synthetic/);
});

test("test child environment drops inherited secrets and disables integrations", () => {
  const child = createTestChildEnvironment(validConfig, {
    PATH: "safe-path",
    DATABASE_URL: "postgresql://production.invalid/prod",
    SMTP_PASS: "inherited-secret",
    RAZORPAY_KEY_SECRET: "inherited-secret",
    NODE_ENV: "production",
  });
  assert.equal(child.DATABASE_URL, validConfig.BIDMI_TEST_DATABASE_URL);
  assert.equal(child.NODE_ENV, "test");
  assert.equal(child.TZ, "UTC");
  assert.equal(child.SMTP_PASS, "");
  assert.equal(child.RAZORPAY_KEY_SECRET, "");
  assert.equal(child.BILLING_PROVIDER_MODE, "DISABLED");
  assert.equal(child.DATABASE_URL.includes("production.invalid"), false);
});

test("network allowlist defaults to loopback and only accepts literal optional IPs", () => {
  assert.equal(isAllowedTestNetworkHost("127.0.0.1"), true);
  assert.equal(isTestLoopbackHost("::ffff:127.0.0.2"), true);
  assert.equal(isTestLoopbackHost("::ffff:10.0.0.2"), false);
  assert.equal(isAllowedTestNetworkHost("api.razorpay.com"), false);
  assert.equal(isAllowedTestNetworkHost("192.0.2.4", ["192.0.2.4"]), true);
  assert.deepEqual(parseNetworkAllowlist("192.0.2.4"), ["192.0.2.4"]);
  assert.throws(() => parseNetworkAllowlist("api.example.com"), /literal IP/);
});

test("network preload blocks outbound HTTP and fetch before opening a socket", () => {
  const directory = path.dirname(fileURLToPath(import.meta.url));
  const preload = path.join(directory, "block-external-network.cjs");
  const script = "Promise.all([fetch('https://198.51.100.10/blocked'), new Promise((resolve, reject) => require('node:https').get('https://198.51.100.10/blocked', resolve).on('error', reject))]).catch((error) => { console.error(error.code); process.exitCode = 0; })";
  const result = spawnSync(process.execPath, ["--require", preload, "--eval", script], {
    encoding: "utf8",
    env: { PATH: process.env.PATH ?? "", BIDMI_TEST_NETWORK_ALLOWLIST: "" },
    timeout: 3000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(`${result.stdout}\n${result.stderr}`, /BIDMI_TEST_EXTERNAL_NETWORK_BLOCKED/);
});
