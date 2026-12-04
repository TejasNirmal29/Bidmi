import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { EmailOutboxWorker, enqueueEmail, processEmailOutboxBatch, MAX_EMAIL_ATTEMPTS } from "./email-outbox.mts";

async function queued(key = randomUUID()) {
  await enqueueEmail(prisma, {
    recipient: `${key.slice(0, 12)}@example.invalid`,
    template: "REGISTRATION_VERIFICATION",
    payload: { name: "Synthetic", verificationUrl: "https://app.example.invalid/verify?token=synthetic", expiresInHours: 24 },
    idempotencyKey: key,
  });
  return prisma.emailOutbox.findUniqueOrThrow({ where: { idempotencyKey: key } });
}

test("two concurrent batches do not claim or deliver the same active outbox job", async () => {
  const row = await queued();
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  let calls = 0;
  const onlyRow = { idempotencyKeys: [row.idempotencyKey] };
  const first = processEmailOutboxBatch(async () => { calls += 1; await blocked; }, 1, prisma, onlyRow);
  await new Promise((resolve) => setTimeout(resolve, 100));
  const second = await processEmailOutboxBatch(async () => { calls += 1; }, 1, prisma, onlyRow);
  assert.equal(second.claimed, 0);
  release();
  assert.equal((await first).sent, 1);
  assert.equal(calls, 1);
  assert.equal((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: row.id } })).status, "SENT");
});

test("stale claim is recovered and old worker cannot mark the new owner's message sent", async () => {
  const row = await queued();
  let release!: () => void;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const onlyRow = { idempotencyKeys: [row.idempotencyKey] };
  const stale = processEmailOutboxBatch(async () => blocked, 1, prisma, onlyRow);
  await new Promise((resolve) => setTimeout(resolve, 100));
  await prisma.emailOutbox.update({ where: { id: row.id }, data: { lockedAt: new Date(Date.now() - 120_000) } });
  let secondCalls = 0;
  const fresh = await processEmailOutboxBatch(async () => { secondCalls += 1; }, 1, prisma, onlyRow);
  release();
  const staleResult = await stale;
  assert.equal(fresh.sent, 1);
  assert.equal(secondCalls, 1);
  assert.equal(staleResult.sent, 0);
  assert.equal((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: row.id } })).status, "SENT");
});

test("transient transport failure schedules exponential retry and later recovers", async () => {
  const row = await queued();
  const onlyRow = { idempotencyKeys: [row.idempotencyKey] };
  const result = await processEmailOutboxBatch(async () => { throw new Error("temporary"); }, 1, prisma, onlyRow);
  assert.equal(result.retried, 1);
  const retry = await prisma.emailOutbox.findUniqueOrThrow({ where: { id: row.id } });
  assert.equal(retry.status, "PENDING");
  assert.ok(retry.availableAt.getTime() >= Date.now() + 9_000);
  await prisma.emailOutbox.update({ where: { id: row.id }, data: { availableAt: new Date(0) } });
  assert.equal((await processEmailOutboxBatch(async () => {}, 1, prisma, onlyRow)).sent, 1);
});

test("maximum attempts produce terminal failure", async () => {
  const row = await queued();
  await prisma.emailOutbox.update({ where: { id: row.id }, data: { attempts: MAX_EMAIL_ATTEMPTS - 1 } });
  const result = await processEmailOutboxBatch(async () => { throw new Error("permanent"); }, 1, prisma, { idempotencyKeys: [row.idempotencyKey] });
  assert.equal(result.failed, 1);
  assert.equal((await prisma.emailOutbox.findUniqueOrThrow({ where: { id: row.id } })).status, "FAILED");
});

test("duplicate key is idempotent and conflicting ownership is rejected", async () => {
  const key = randomUUID();
  const input = {
    recipient: "one@example.invalid",
    template: "REGISTRATION_VERIFICATION" as const,
    payload: { name: "Synthetic", verificationUrl: "https://app.example.invalid/verify?token=synthetic", expiresInHours: 24 },
    idempotencyKey: key,
  };
  assert.deepEqual(await enqueueEmail(prisma, input), { created: true });
  assert.deepEqual(await enqueueEmail(prisma, input), { created: false });
  await assert.rejects(() => enqueueEmail(prisma, { ...input, recipient: "two@example.invalid" }));
});

async function waitForSent(id: string, timeoutMs = 5_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const row = await prisma.emailOutbox.findUniqueOrThrow({ where: { id } });
    if (row.status === "SENT" || row.status === "FAILED") return row;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("EmailOutbox worker did not finish before the test timeout");
}

test("polling worker delivers with fake transport, reports health and drains on graceful shutdown", async () => {
  const row = await queued();
  const delivered: string[] = [];
  const worker = new EmailOutboxWorker(async (message) => { delivered.push(message.template); }, {
    intervalMs: 20, batchSize: 1, db: prisma, idempotencyKeys: [row.idempotencyKey],
  });
  assert.equal(worker.health().running, false);
  worker.start();
  const sent = await waitForSent(row.id);
  assert.equal(sent.status, "SENT");
  assert.deepEqual(delivered, ["REGISTRATION_VERIFICATION"]);
  assert.equal(worker.health().ready, true);
  assert.equal(await worker.stop(), true);
  assert.equal(worker.health().running, false);
});

test("worker restart recovers a stale processing claim using the fake transport", async () => {
  const row = await queued();
  await prisma.emailOutbox.update({ where: { id: row.id }, data: {
    status: "PROCESSING", attempts: 1, lockedAt: new Date(Date.now() - 120_000), claimToken: "stale-worker-token",
  } });
  let sends = 0;
  const restarted = new EmailOutboxWorker(async () => { sends += 1; }, {
    intervalMs: 20, batchSize: 1, db: prisma, idempotencyKeys: [row.idempotencyKey],
  });
  restarted.start();
  const recovered = await waitForSent(row.id);
  assert.equal(recovered.status, "SENT");
  assert.equal(recovered.attempts, 2);
  assert.equal(sends, 1);
  assert.equal(await restarted.stop(), true);
});
