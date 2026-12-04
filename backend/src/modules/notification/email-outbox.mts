import { z } from "zod";
import type { Prisma, PrismaClient } from "@prisma/client";
import { prismaUnscoped } from "@/lib/prisma.mts";
import { randomUUID } from "node:crypto";
import { EMAIL_TEMPLATE_REGISTRY, validateOutboxPayload, type EmailTemplateId } from "./email-template-system.mts";

export const EmailTemplateSchema = z.enum(Object.keys(EMAIL_TEMPLATE_REGISTRY) as [EmailTemplateId, ...EmailTemplateId[]]);
const recipientSchema = z.string().trim().max(254).email().transform((value) => value.toLowerCase());
export type EmailOutboxTransaction = Prisma.TransactionClient;

export async function enqueueEmail(
  tx: EmailOutboxTransaction | PrismaClient,
  input: { recipient: string; template: z.infer<typeof EmailTemplateSchema>; payload: Record<string, unknown>; idempotencyKey: string; organizationId?: string | null },
) {
  const recipient = recipientSchema.parse(input.recipient);
  const template = EmailTemplateSchema.parse(input.template);
  validateOutboxPayload(template, recipient, input.payload);
  if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 200) throw new TypeError("Invalid email idempotency key");
  const created = await tx.emailOutbox.createMany({
    data: [{ recipient, template, payload: input.payload as Prisma.InputJsonValue, idempotencyKey: input.idempotencyKey, organizationId: input.organizationId ?? null }],
    skipDuplicates: true,
  });
  if (created.count) return { created: true };
  const existing = await tx.emailOutbox.findUnique({ where: { idempotencyKey: input.idempotencyKey }, select: { organizationId: true, recipient: true, template: true } });
  if (!existing || existing.organizationId !== (input.organizationId ?? null) || existing.recipient !== recipient || existing.template !== template) {
    throw new Error("Email idempotency key conflicts with a different notification");
  }
  return { created: false };
}

export type EmailTransport = (message: { to: string; template: string; payload: Record<string, unknown> }) => Promise<void>;
export interface EmailOutboxBatchTotals { claimed: number; sent: number; retried: number; failed: number; }
export const MAX_EMAIL_ATTEMPTS = Number(process.env.EMAIL_OUTBOX_MAX_ATTEMPTS ?? 8);
const LEASE_SECONDS = 60;

export async function processEmailOutboxBatch(
  transport: EmailTransport,
  limit = 20,
  client?: PrismaClient,
  options: { idempotencyKeys?: readonly string[] } = {},
): Promise<{ claimed: number; sent: number; retried: number; failed: number }> {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new RangeError("limit must be 1..100");
  const db = client ?? prismaUnscoped;
  const idempotencyKeys = options.idempotencyKeys?.length ? [...options.idempotencyKeys] : null;
  const claimToken = randomUUID();
  const jobs = await db.$transaction(async (tx) => tx.$queryRaw<Array<{ id: string; recipient: string; template: string; payload: Record<string, unknown>; attempts: number }>>`
    WITH candidates AS (
      SELECT id FROM email_outbox WHERE attempts < ${MAX_EMAIL_ATTEMPTS}
        AND (${idempotencyKeys}::text[] IS NULL OR "idempotencyKey" = ANY(${idempotencyKeys}::text[]))
        AND "availableAt" <= now() AND (status='PENDING' OR (status='PROCESSING' AND "lockedAt" < now() - (${LEASE_SECONDS} * interval '1 second')))
      ORDER BY "availableAt", "createdAt" FOR UPDATE SKIP LOCKED LIMIT ${limit}
    ) UPDATE email_outbox e SET status='PROCESSING', attempts=e.attempts+1, "lockedAt"=now(), "claimToken"=${claimToken}, "updatedAt"=now()
      FROM candidates c WHERE e.id=c.id RETURNING e.id,e.recipient,e.template,e.payload,e.attempts`);
  let sent = 0, retried = 0, failed = 0;
  for (const job of jobs) {
    try {
      await transport({ to: job.recipient, template: job.template, payload: job.payload });
      const completed = await db.emailOutbox.updateMany({ where: { id: job.id, status: "PROCESSING", claimToken }, data: { status: "SENT", sentAt: new Date(), lockedAt: null, claimToken: null, lastError: null } });
      if (completed.count === 1) sent += 1;
    } catch (error) {
      const terminal = job.attempts >= MAX_EMAIL_ATTEMPTS;
      const delay = Math.min(3600, 10 * 2 ** Math.min(job.attempts - 1, 8)) + Math.floor(Math.random() * 5);
      const updated = await db.emailOutbox.updateMany({ where: { id: job.id, status: "PROCESSING", claimToken }, data: { status: terminal ? "FAILED" : "PENDING", availableAt: terminal ? undefined : new Date(Date.now() + delay * 1000), lockedAt: null, claimToken: null, lastError: error instanceof Error ? error.name.slice(0, 80) : "DeliveryError" } });
      if (updated.count === 1) { if (terminal) failed += 1; else retried += 1; }
    }
  }
  return { claimed: jobs.length, sent, retried, failed };
}

export class EmailOutboxWorker {
  private timer?: ReturnType<typeof setTimeout>;
  private inFlight?: Promise<void>;
  private stopped = true;
  private lastBatchAt: Date | null = null;
  private lastFailureAt: Date | null = null;
  private totals = { claimed: 0, sent: 0, retried: 0, failed: 0 };
  constructor(
    private readonly transport: EmailTransport,
    private readonly options: {
      intervalMs?: number;
      batchSize?: number;
      db?: PrismaClient;
      /** Internal test selector only; deployment configuration never populates it. */
      idempotencyKeys?: readonly string[];
      onBatch?: (result: Readonly<EmailOutboxBatchTotals>) => void;
      onError?: (category: string) => void;
    } = {},
  ) {}

  start(): void { if (this.stopped) { this.stopped = false; this.schedule(0); } }

  /** Stops polling and waits a bounded time. A timed-out claim is left for lease recovery. */
  async stop(timeoutMs = 5_000): Promise<boolean> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (!this.inFlight) return true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const drained = await Promise.race([
      this.inFlight.then(() => true),
      new Promise<boolean>((resolve) => { timeout = setTimeout(() => resolve(false), Math.max(0, timeoutMs)); }),
    ]);
    if (timeout) clearTimeout(timeout);
    return drained;
  }

  health() {
    return {
      running: !this.stopped,
      ready: !this.stopped && this.lastBatchAt !== null && (!this.lastFailureAt || this.lastBatchAt >= this.lastFailureAt),
      lastBatchAt: this.lastBatchAt,
      totals: { ...this.totals },
    };
  }

  private async runBatch(): Promise<void> {
    try {
      const result = await processEmailOutboxBatch(this.transport, this.options.batchSize ?? 20, this.options.db ?? prismaUnscoped,
        { ...(this.options.idempotencyKeys ? { idempotencyKeys: this.options.idempotencyKeys } : {}) });
      this.lastBatchAt = new Date();
      this.totals = {
        claimed: this.totals.claimed + result.claimed,
        sent: this.totals.sent + result.sent,
        retried: this.totals.retried + result.retried,
        failed: this.totals.failed + result.failed,
      };
      this.options.onBatch?.({ ...this.totals });
    } catch (error) {
      const category = error instanceof Error ? error.name : "UnknownError";
      this.lastFailureAt = new Date();
      this.options.onError?.(category);
      // Never log recipient, payload, verification links, transport messages or credentials.
      console.error("[email-outbox] batch failed", { category });
    }
  }

  private schedule(ms: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      if (!this.inFlight) this.inFlight = this.runBatch().finally(() => { this.inFlight = undefined; this.schedule(this.options.intervalMs ?? 1_000); });
    }, ms); this.timer.unref?.();
  }
}
