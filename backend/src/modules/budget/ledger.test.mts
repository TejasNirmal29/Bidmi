import test from "node:test";
import assert from "node:assert/strict";

import { computeLineBalances } from "./ledger-math.mts";

test("computeLineBalances tracks commit, spend, and release", () => {
  const planned = 100_000;
  const afterCommit = computeLineBalances(planned, [
    { type: "COMMIT", amount: 30_000 },
  ]);
  assert.equal(afterCommit.planned, 100_000);
  assert.equal(afterCommit.committed, 30_000);
  assert.equal(afterCommit.spent, 0);
  assert.equal(afterCommit.available, 70_000);

  const afterSpend = computeLineBalances(planned, [
    { type: "COMMIT", amount: 30_000 },
    { type: "SPEND", amount: 30_000 },
  ]);
  assert.equal(afterSpend.committed, 0);
  assert.equal(afterSpend.spent, 30_000);
  assert.equal(afterSpend.available, 70_000);

  const afterRelease = computeLineBalances(planned, [
    { type: "COMMIT", amount: 30_000 },
    { type: "RELEASE", amount: 30_000 },
  ]);
  assert.equal(afterRelease.committed, 0);
  assert.equal(afterRelease.spent, 0);
  assert.equal(afterRelease.available, 100_000);
});

test("computeLineBalances flags over-commit scenarios", () => {
  const balances = computeLineBalances(50_000, [
    { type: "COMMIT", amount: 40_000 },
    { type: "COMMIT", amount: 20_000 },
  ]);
  assert.equal(balances.committed, 60_000);
  assert.equal(balances.available, -10_000);
});

test("computeLineBalances keeps 2-decimal cents precision", () => {
  const planned = 1000;
  const afterCommit = computeLineBalances(planned, [
    { type: "COMMIT", amount: 333.33 },
  ]);

  assert.equal(afterCommit.committed, 333.33);
  assert.equal(afterCommit.spent, 0);
  assert.equal(afterCommit.available, 666.67);

  const afterSpend = computeLineBalances(planned, [
    { type: "COMMIT", amount: 333.33 },
    { type: "SPEND", amount: 333.33 },
  ]);

  assert.equal(afterSpend.committed, 0);
  assert.equal(afterSpend.spent, 333.33);
  assert.equal(afterSpend.available, 666.67);
});
