import type { BillingWebhookEventHandler } from "./durable-webhook-processor.mts";

export interface BillingWebhookBatchResult {
  claimed: number;
  processed: number;
  quarantined: number;
  retried: number;
}

export interface BillingWebhookBatchRunner {
  processBatch(handler: BillingWebhookEventHandler, options?: { limit?: number; leaseSeconds?: number; maxAttempts?: number }): Promise<BillingWebhookBatchResult>;
}

export interface BillingWebhookWorkerTotals extends BillingWebhookBatchResult {}

/** Single-process poller. Claims remain safe across instances due to database SKIP LOCKED leases. */
export class DurableBillingWebhookWorker {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> | undefined;
  private stopped = true;
  private consecutiveFailures = 0;
  private lastBatchAt: Date | null = null;
  private totals: BillingWebhookWorkerTotals = { claimed: 0, processed: 0, quarantined: 0, retried: 0 };

  constructor(
    private readonly processor: BillingWebhookBatchRunner,
    private readonly handler: BillingWebhookEventHandler,
    private readonly options: { pollIntervalMs?: number; batchSize?: number; leaseSeconds?: number; maxAttempts?: number; onFailure?: () => void; onBatch?: (totals: Readonly<BillingWebhookWorkerTotals>) => void } = {},
  ) {}

  health() {
    return { running: !this.stopped, ready: !this.stopped && this.consecutiveFailures < 3, consecutiveFailures: this.consecutiveFailures, lastBatchAt: this.lastBatchAt, totals: { ...this.totals } };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.schedule(0);
  }

  async stop(drainTimeoutMs = 2_000): Promise<boolean> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.inFlight) return true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const drained = await Promise.race([
      this.inFlight.then(() => true),
      new Promise<boolean>((resolve) => { timeout = setTimeout(() => resolve(false), drainTimeoutMs); }),
    ]);
    if (timeout) clearTimeout(timeout);
    return drained;
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => { void this.runBatch(); }, delayMs);
    this.timer.unref?.();
  }

  private async runBatch(): Promise<void> {
    if (this.stopped || this.inFlight) return;
    this.inFlight = this.processor.processBatch(this.handler, {
      limit: this.options.batchSize ?? 25,
      leaseSeconds: this.options.leaseSeconds ?? 60,
      maxAttempts: this.options.maxAttempts ?? 8,
    }).then((result) => {
      this.consecutiveFailures = 0;
      this.lastBatchAt = new Date();
      this.totals = {
        claimed: this.totals.claimed + result.claimed,
        processed: this.totals.processed + result.processed,
        quarantined: this.totals.quarantined + result.quarantined,
        retried: this.totals.retried + result.retried,
      };
      this.options.onBatch?.({ ...this.totals });
    }).catch(() => {
      this.consecutiveFailures += 1;
      this.options.onFailure?.();
    }).finally(() => {
      this.inFlight = undefined;
      const backoff = this.consecutiveFailures
        ? Math.min(30_000, 1_000 * 2 ** Math.min(this.consecutiveFailures - 1, 5))
        : this.options.pollIntervalMs ?? 1_000;
      this.schedule(backoff);
    });
    await this.inFlight;
  }
}
