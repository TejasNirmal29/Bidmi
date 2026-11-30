import type { BillingInvoiceIssuanceService } from "./billing-invoice-issuance.service.mts";
import type { InvoiceReconciliationJob, PostgresBillingInvoiceReconciliationRepository } from "../repositories/billing-invoice-reconciliation.repository.mts";

const POLICY_CODES = new Set([
  "TAX_POLICY_PENDING", "INVOICE_POLICY_PENDING", "SUPPLIER_TAX_IDENTITY_PENDING",
  "TAX_JURISDICTION_POLICY_PENDING", "TAX_JURISDICTION_PENDING",
  "INVOICE_NUMBER_POLICY_PENDING", "INVOICE_NUMBER_FORMAT_INVALID", "HISTORICAL_PAYMENT_CONTEXT_PENDING", "UPGRADE_INVOICE_WORKFLOW_REQUIRED", "NON_LIVE_PAYMENT_LEGAL_INVOICE_BLOCKED",
]);

export interface InvoiceReconciliationIssuer {
  issue(organizationId: string, paymentId: string): Promise<{ status: "ISSUED" | "ALREADY_ISSUED" | "ISSUANCE_IN_PROGRESS" }>;
}

export class BillingInvoiceReconciliationWorker {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stopped = true;
  private inFlight: Promise<void> | undefined;
  private lastBatchAt: Date | null = null;
  private lastFailureAt: Date | null = null;
  private totals = { claimed: 0, issued: 0, retried: 0, policyBlocked: 0 };
  constructor(
    private readonly repository: PostgresBillingInvoiceReconciliationRepository,
    private readonly issuer: InvoiceReconciliationIssuer,
    private readonly onFailure: (code: string) => void = () => undefined,
  ) {}

  health() { return { running: !this.stopped, ready: !this.stopped && this.lastBatchAt !== null && (!this.lastFailureAt || this.lastBatchAt >= this.lastFailureAt), lastBatchAt: this.lastBatchAt, totals: { ...this.totals } }; }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.schedule(0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    await this.inFlight;
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.inFlight = this.runOnce().then((totals) => {
        this.lastBatchAt = new Date();
        this.totals = { claimed: this.totals.claimed + totals.claimed, issued: this.totals.issued + totals.issued, retried: this.totals.retried + totals.retried, policyBlocked: this.totals.policyBlocked + totals.policyBlocked };
        if (totals.claimed) console.info("[billing-invoice-worker] batch complete", totals);
      }).catch(() => { this.lastFailureAt = new Date(); this.onFailure("INVOICE_WORKER_BATCH_FAILED"); }).finally(() => {
        this.inFlight = undefined;
        this.schedule(5_000);
      });
    }, delayMs);
    this.timer.unref?.();
  }

  async runOnce(limit = 20): Promise<{ claimed: number; issued: number; retried: number; policyBlocked: number }> {
    const jobs = await this.repository.claim(limit);
    const result = { claimed: jobs.length, issued: 0, retried: 0, policyBlocked: 0 };
    for (const job of jobs) {
      try {
        const issued = await this.issuer.issue(job.organizationId, job.paymentId);
        if (issued.status === "ISSUANCE_IN_PROGRESS") {
          await this.repository.defer(job, { code: "INVOICE_ISSUANCE_BUSY", policyBlocked: false });
          result.retried += 1;
        } else {
          await this.repository.complete(job);
          result.issued += 1;
        }
      } catch (error) {
        const code = error && typeof error === "object" && "code" in error && typeof error.code === "string"
          ? error.code
          : error instanceof Error && /^[A-Z0-9_]{1,80}$/.test(error.message) ? error.message : "INVOICE_RECONCILIATION_FAILED";
        const policyBlocked = POLICY_CODES.has(code);
        await this.repository.defer(job, { code, policyBlocked });
        this.onFailure(code);
        if (policyBlocked) result.policyBlocked += 1;
        else result.retried += 1;
      }
    }
    return result;
  }
}

export type InvoiceWorkerJob = InvoiceReconciliationJob;
