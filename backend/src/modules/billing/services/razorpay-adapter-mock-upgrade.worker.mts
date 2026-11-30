import { RazorpayAdapterMockUpgradeService } from "./razorpay-adapter-mock-upgrade.service.mts";

/** Disposable-runtime lifecycle recovery; no provider mutation is retried from an ambiguous intent. */
export class RazorpayAdapterMockUpgradeWorker {
  private timer: NodeJS.Timeout | null = null;
  private inFlight: Promise<unknown> | null = null;

  constructor(private readonly service: RazorpayAdapterMockUpgradeService, private readonly enabled: boolean) {}

  start(intervalMs = 5_000): void {
    if (!this.enabled || this.timer) return;
    this.timer = setInterval(() => { void this.runOnce(); }, intervalMs);
    this.timer.unref?.();
    void this.runOnce();
  }

  async runOnce(limit = 25) {
    if (!this.enabled) return { webhookScanned: 0, webhooksProcessed: 0, webhooksFailed: 0, operationsScanned: 0, recovered: 0, deferred: 0, invoicesProcessed: 0, invoicesFailed: 0 };
    if (this.inFlight) return this.inFlight;
    this.inFlight = this.service.recoverBatch(limit).catch((error) => {
      console.error("[razorpay-mock-upgrade-worker] recovery batch failed", error instanceof Error ? error.message : "UNKNOWN");
      return { webhookScanned: 0, webhooksProcessed: 0, webhooksFailed: 1, operationsScanned: 0, recovered: 0, deferred: 1, invoicesProcessed: 0, invoicesFailed: 1 };
    });
    try { return await this.inFlight; }
    finally { this.inFlight = null; }
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    await this.inFlight;
  }
}

export function createRazorpayAdapterMockUpgradeWorker(service: RazorpayAdapterMockUpgradeService, enabled: boolean) {
  return new RazorpayAdapterMockUpgradeWorker(service, enabled);
}
