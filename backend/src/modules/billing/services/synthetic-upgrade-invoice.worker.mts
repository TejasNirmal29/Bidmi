import type { Pool } from "pg";
import { SyntheticUpgradeVerticalSliceService } from "./synthetic-upgrade-vertical-slice.service.mts";

/** Synthetic-only invoice outbox worker; no legal invoice issuer is referenced. */
export class SyntheticUpgradeInvoiceWorker {
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<unknown> | null = null;

  constructor(private readonly service: SyntheticUpgradeVerticalSliceService, private readonly enabled: boolean) {}

  start(intervalMs = 5_000): void {
    if (!this.enabled || this.timer) return;
    this.timer = setInterval(() => { void this.runOnce(); }, intervalMs);
    this.timer.unref?.();
    void this.runOnce();
  }

  async runOnce(): Promise<{ processed: number; failed: number }> {
    if (!this.enabled) return { processed: 0, failed: 0 };
    if (this.inFlight) return (await this.inFlight) as { processed: number; failed: number };
    this.inFlight = this.service.processInvoiceOutbox(25).catch((error) => {
      console.error("[synthetic-upgrade-invoice-worker] guarded batch failed", error instanceof Error ? error.message : "UNKNOWN");
      return { processed: 0, failed: 1 };
    });
    try { return (await this.inFlight) as { processed: number; failed: number }; }
    finally { this.inFlight = null; }
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.inFlight;
  }
}

export function createSyntheticUpgradeInvoiceWorker(pool: Pool, enabled: boolean): SyntheticUpgradeInvoiceWorker {
  return new SyntheticUpgradeInvoiceWorker(new SyntheticUpgradeVerticalSliceService(pool, enabled), enabled);
}
