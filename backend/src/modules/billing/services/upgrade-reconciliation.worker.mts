import type { Pool } from "pg";
import { PostgresUpgradeExecutionJournalRepository } from "./upgrade-execution-journal.repository.mts";

export interface UpgradeReconciliationProviderPort {
  fetchSubscription(providerSubscriptionId: string): Promise<{
    providerSubscriptionId: string;
    planId: string;
    status: string;
  }>;
}

/**
 * Recovery worker for durable upgrade execution operations.
 * Uses listRecoverable() + claimLease() + read-only provider reconciliation.
 * Never blindly redispatches an ambiguous provider mutation.
 * Disabled by default.
 */
export class UpgradeReconciliationWorker {
  private readonly journal: PostgresUpgradeExecutionJournalRepository;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly pool: Pool,
    private readonly provider: UpgradeReconciliationProviderPort,
    private readonly enabled: boolean = false,
  ) {
    this.journal = new PostgresUpgradeExecutionJournalRepository(pool, enabled);
  }

  start(intervalMs = 15_000): void {
    if (!this.enabled || this.timer) return;
    this.timer = setInterval(() => {
      void this.runOnce().catch(() => undefined);
    }, intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  async runOnce(limit = 50): Promise<{ scanned: number; inspected: number; skipped: number }> {
    if (!this.enabled) {
      return { scanned: 0, inspected: 0, skipped: 0 };
    }

    const recoverable = await this.journal.listRecoverable(limit);
    let inspected = 0;
    let skipped = 0;

    for (const op of recoverable) {
      const lease = await this.journal.claimLease({
        organizationId: op.organizationId,
        operationId: op.id,
        leaseMs: 30_000,
      });
      if (!lease) {
        skipped += 1;
        continue;
      }

      try {
        const subId = op.replacementProviderSubscriptionId ?? op.sourceProviderSubscriptionId;
        if (!subId) {
          skipped += 1;
          continue;
        }
        // This worker has read-only provider evidence only. It cannot resolve
        // a financial operation or advance its durable state from subscription
        // status alone, so leave state transitions to the coordinator/recovery
        // policy and report the provider read as inspected.
        await this.provider.fetchSubscription(subId);
        inspected += 1;
      } finally {
        await this.journal.releaseLease({
          organizationId: op.organizationId,
          operationId: op.id,
          lease,
        });
      }
    }

    return { scanned: recoverable.length, inspected, skipped };
  }

  /** Reconciles a single tenant-scoped operation by ID; never scans other organizations. */
  async reconcileSingleOperation(
    organizationId: string,
    operationId: string,
  ): Promise<{ inspected: boolean; status: string }> {
    if (!this.enabled) {
      return { inspected: false, status: "DISABLED" };
    }
    const opRes = await this.pool.query<{
      id: string;
      organizationId: string;
      sourceProviderSubscriptionId: string;
      replacementProviderSubscriptionId: string | null;
      status: string;
    }>(
      `SELECT id, "organizationId", "sourceProviderSubscriptionId", "replacementProviderSubscriptionId", status
       FROM billing_upgrade_execution_operations
       WHERE id = $1 AND "organizationId" = $2`,
      [operationId, organizationId],
    );
    const op = opRes.rows[0];
    if (!op) {
      return { inspected: false, status: "NOT_FOUND" };
    }
    const lease = await this.journal.claimLease({
      organizationId: op.organizationId,
      operationId: op.id,
      leaseMs: 30_000,
    });
    if (!lease) {
      return { inspected: false, status: "LEASE_CONTENDED" };
    }
    try {
      const subId = op.replacementProviderSubscriptionId ?? op.sourceProviderSubscriptionId;
      const snap = await this.provider.fetchSubscription(subId);
      if (snap.providerSubscriptionId !== subId) {
        return { inspected: false, status: "PROVIDER_IDENTITY_MISMATCH" };
      }
      return { inspected: true, status: snap.status };
    } finally {
      await this.journal.releaseLease({
        organizationId: op.organizationId,
        operationId: op.id,
        lease,
      });
    }
  }
}
