import test from "node:test";
import assert from "node:assert/strict";
import {
  CLAIM_STALE_MS,
  pendingReminderWhere,
} from "./closingReminder.claim.mts";

test("pendingReminderWhere excludes permanently sent rows", () => {
  const where = pendingReminderWhere(new Date());
  assert.equal(where.closingReminderSentAt, null);
});

test("pendingReminderWhere allows null claim or stale claim only", () => {
  const now = new Date("2026-09-09T12:00:00.000Z");
  const where = pendingReminderWhere(now);
  const or = where.OR as Array<Record<string, unknown>>;
  assert.ok(Array.isArray(or));
  assert.deepEqual(or[0], { closingReminderClaimedAt: null });
  const stale = or[1]?.closingReminderClaimedAt as { lt: Date };
  assert.ok(stale?.lt instanceof Date);
  assert.equal(stale.lt.getTime(), now.getTime() - CLAIM_STALE_MS);
});

test("fresh claim is not stale until CLAIM_STALE_MS elapses", () => {
  const claimedAt = new Date("2026-09-09T12:00:00.000Z");
  const now = new Date(claimedAt.getTime() + CLAIM_STALE_MS - 1);
  const staleBefore = new Date(now.getTime() - CLAIM_STALE_MS);
  assert.ok(claimedAt.getTime() >= staleBefore.getTime());
  const later = new Date(claimedAt.getTime() + CLAIM_STALE_MS + 1);
  const laterStaleBefore = new Date(later.getTime() - CLAIM_STALE_MS);
  assert.ok(claimedAt.getTime() < laterStaleBefore.getTime());
});
