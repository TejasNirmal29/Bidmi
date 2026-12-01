import assert from "node:assert/strict";
import test from "node:test";
import { withPlanChangeTransactionRetry } from "./postgres-transaction-retry.mts";

test("plan change validation transaction retries only rolled-back PostgreSQL conflicts", async () => {
  let attempts = 0;
  const result = await withPlanChangeTransactionRetry(async () => {
    attempts += 1;
    if (attempts < 3) throw { code: "P2010", meta: { code: "40P01", message: "deadlock detected" } };
    return "acquired";
  });
  assert.equal(result, "acquired");
  assert.equal(attempts, 3);
});

test("plan change transaction does not retry business conflicts or exceed its bounded attempts", async () => {
  let attempts = 0;
  const conflict = Object.assign(new Error("Payment verification is already being processed"), { statusCode: 409 });
  await assert.rejects(withPlanChangeTransactionRetry(async () => {
    attempts += 1;
    throw conflict;
  }), conflict);
  assert.equal(attempts, 1);

  attempts = 0;
  await assert.rejects(withPlanChangeTransactionRetry(async () => {
    attempts += 1;
    throw { code: "40P01", message: "deadlock detected" };
  }), (error: unknown) => Boolean(error && typeof error === "object"
    && (error as { code?: string; message?: string }).code === "40P01"
    && (error as { message?: string }).message === "deadlock detected"));
  assert.equal(attempts, 3);
});
