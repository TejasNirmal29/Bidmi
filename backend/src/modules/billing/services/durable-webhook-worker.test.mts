import assert from "node:assert/strict";
import test from "node:test";
import { DurableBillingWebhookWorker } from "./durable-webhook-worker.mts";

test("webhook worker does not overlap batches and stops polling", async () => {
  let calls = 0;
  let release: (() => void) | undefined;
  const worker = new DurableBillingWebhookWorker(
    { processBatch: async () => {
      calls += 1;
      if (calls === 1) await new Promise<void>((resolve) => { release = resolve; });
      return { claimed: 0, processed: 0, quarantined: 0, retried: 0 };
    } },
    { prepare: async () => ({ kind: "quarantine", diagnosticsCode: "NOT_USED" }) },
    { pollIntervalMs: 10, onFailure: () => assert.fail("unexpected worker failure") },
  );
  worker.start();
  assert.equal(worker.health().running, true);
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(calls, 1);
  release?.();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls, 2);
  assert.equal(worker.health().ready, true);
  assert.equal(worker.health().totals.claimed, 0);
  assert.equal(await worker.stop(100), true);
  const stoppedAt = calls;
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(calls, stoppedAt);
});

test("worker reports a bounded drain timeout without rescheduling", async () => {
  let release: (() => void) | undefined;
  let calls = 0;
  const worker = new DurableBillingWebhookWorker(
    { processBatch: async () => {
      calls += 1;
      await new Promise<void>((resolve) => { release = resolve; });
      return { claimed: 1, processed: 0, quarantined: 0, retried: 1 };
    } },
    { prepare: async () => ({ kind: "quarantine", diagnosticsCode: "NOT_USED" }) },
    { pollIntervalMs: 10 },
  );
  worker.start();
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(await worker.stop(1), false);
  release?.();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(calls, 1);
});
