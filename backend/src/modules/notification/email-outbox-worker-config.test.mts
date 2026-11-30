import assert from "node:assert/strict";
import test from "node:test";
import { readEmailOutboxWorkerConfig } from "./email-outbox-worker-config.mts";

const enabled = {
  EMAIL_OUTBOX_ENABLED: "true",
  EMAIL_OUTBOX_SMTP_ROTATED_APPROVED: "true",
  EMAIL_OUTBOX_SMTP_APPROVAL_REF: "ROTATION-DECISION-TEST",
  SMTP_HOST: "smtp.invalid", SMTP_PORT: "465", SMTP_USER: "synthetic-user", SMTP_PASS: "synthetic-password",
  MAIL_FROM_ADDRESS: "no-reply@example.invalid",
} as NodeJS.ProcessEnv;

test("EmailOutbox worker is disabled by default", () => {
  assert.deepEqual(readEmailOutboxWorkerConfig({} as NodeJS.ProcessEnv), { enabled: false });
});

test("enabled EmailOutbox worker requires explicit rotated-SMTP approval", () => {
  assert.throws(() => readEmailOutboxWorkerConfig({ ...enabled, EMAIL_OUTBOX_SMTP_ROTATED_APPROVED: "false" }), /rotation reference/);
  assert.throws(() => readEmailOutboxWorkerConfig({ ...enabled, EMAIL_OUTBOX_SMTP_APPROVAL_REF: " " }), /rotation reference/);
});

test("enabled EmailOutbox worker validates SMTP and bounded worker settings without echoing secrets", () => {
  assert.deepEqual(readEmailOutboxWorkerConfig(enabled), { enabled: true, intervalMs: 1000, batchSize: 20, healthPort: 8090 });
  assert.throws(() => readEmailOutboxWorkerConfig({ ...enabled, SMTP_PASS: "" }), /SMTP_PASS/);
  assert.throws(() => readEmailOutboxWorkerConfig({ ...enabled, EMAIL_OUTBOX_BATCH_SIZE: "101" }), /BATCH_SIZE/);
});

test("local catcher mode is test-only, loopback-only, and does not claim external SMTP rotation", () => {
  const local = {
    NODE_ENV: "test", EMAIL_OUTBOX_ENABLED: "true", EMAIL_OUTBOX_LOCAL_CATCHER_ONLY: "true",
    SMTP_HOST: "127.0.0.1", SMTP_PORT: "1025", SMTP_SECURE: "false",
    SMTP_USER: "", SMTP_PASS: "", MAIL_FROM_ADDRESS: "manual-test@bidmi.local",
  } as NodeJS.ProcessEnv;
  assert.deepEqual(readEmailOutboxWorkerConfig(local), { enabled: true, intervalMs: 1000, batchSize: 20, healthPort: 8090 });
  assert.throws(() => readEmailOutboxWorkerConfig({ ...local, SMTP_HOST: "smtp.example.test" }), /loopback SMTP/);
  assert.throws(() => readEmailOutboxWorkerConfig({ ...local, NODE_ENV: "development" }), /test runtime/);
  assert.throws(() => readEmailOutboxWorkerConfig({ ...local, SMTP_USER: "user" }), /no SMTP credentials/);
});
