import { readFileSync, writeFileSync } from "node:fs";
import { PlanChangeExecutionService, PlanChangeProvider } from "../services/plan-change-execution.service.mts";
import { PlanChangeReconciliationWorker } from "../services/plan-change-reconciliation.worker.mts";

interface MockProviderState {
  payments: Record<string, any>;
  subscriptions: Record<string, any>;
  orders: Record<string, any>;
  mutationCount: number;
}

interface ProviderCrashOptions {
  crashOnUpdateSubscriptionCode?: number;
  crashOnFetchSubscriptionCode?: number;
  delayUpdateSubscriptionMs?: number;
  barrierFilePath?: string;
}

class FileBackedMockProvider implements PlanChangeProvider {
  constructor(
    private readonly stateFilePath: string,
    private readonly crashOptions: ProviderCrashOptions = {}
  ) {}

  private readState(): MockProviderState {
    const raw = readFileSync(this.stateFilePath, "utf8");
    return JSON.parse(raw);
  }

  private writeState(state: MockProviderState): void {
    writeFileSync(this.stateFilePath, JSON.stringify(state, null, 2), "utf8");
  }

  async fetchPayment(paymentId: string) {
    const state = this.readState();
    const payment = state.payments[paymentId];
    if (!payment) throw new Error(`Payment ${paymentId} not found in provider state`);
    return {
      ...payment,
      createdAt: payment.createdAt ? new Date(payment.createdAt) : undefined,
      capturedAt: payment.capturedAt ? new Date(payment.capturedAt) : undefined,
    };
  }

  async fetchSubscription(subscriptionId: string) {
    if (this.crashOptions.crashOnFetchSubscriptionCode) {
      // Simulate crash inside real worker execution while holding DB lease
      process.exit(this.crashOptions.crashOnFetchSubscriptionCode);
    }

    const state = this.readState();
    const sub = state.subscriptions[subscriptionId];
    if (!sub) throw new Error(`Subscription ${subscriptionId} not found in provider state`);
    return {
      ...sub,
      subscriptionId: sub.subscriptionId ?? sub.id ?? subscriptionId,
      currentPeriodStart: sub.currentPeriodStart ? new Date(sub.currentPeriodStart) : new Date(),
      currentPeriodEnd: sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd) : new Date(Date.now() + 30 * 86400000),
    };
  }

  async updateSubscription(subscriptionId: string, input: { planId: string; scheduleChangeAt?: "now" | "cycle_end" }) {
    if (this.crashOptions.barrierFilePath) {
      // Signal that provider update has started and is in flight
      writeFileSync(this.crashOptions.barrierFilePath, JSON.stringify({ updateStarted: true, at: new Date().toISOString() }), "utf8");
      // Block until barrier is released by coordinator
      while (true) {
        await new Promise((r) => setTimeout(r, 50));
        try {
          const raw = readFileSync(this.crashOptions.barrierFilePath, "utf8");
          const parsed = JSON.parse(raw);
          if (parsed.release === true) break;
        } catch {}
      }
    }

    if (this.crashOptions.delayUpdateSubscriptionMs) {
      await new Promise((r) => setTimeout(r, this.crashOptions.delayUpdateSubscriptionMs));
    }

    const state = this.readState();
    const sub = state.subscriptions[subscriptionId];
    if (!sub) throw new Error(`Subscription ${subscriptionId} not found in provider state`);

    state.mutationCount = (state.mutationCount || 0) + 1;
    sub.planId = input.planId;
    this.writeState(state);

    if (this.crashOptions.crashOnUpdateSubscriptionCode) {
      // Hard crash immediately after provider mutation succeeds
      process.exit(this.crashOptions.crashOnUpdateSubscriptionCode);
    }

    return {
      ...sub,
      subscriptionId: sub.subscriptionId ?? sub.id ?? subscriptionId,
      currentPeriodStart: sub.currentPeriodStart ? new Date(sub.currentPeriodStart) : new Date(),
      currentPeriodEnd: sub.currentPeriodEnd ? new Date(sub.currentPeriodEnd) : new Date(Date.now() + 30 * 86400000),
    };
  }

  async createOrder(input: { amount: number; currency: string; receipt: string }) {
    const state = this.readState();
    const id = `order_${Date.now()}`;
    const order = { id, amount: input.amount, currency: input.currency, status: "created" };
    state.orders[id] = order;
    this.writeState(state);
    return order;
  }

  async fetchOrder(orderId: string) {
    const state = this.readState();
    const order = state.orders[orderId];
    if (!order) throw new Error(`Order ${orderId} not found`);
    return order;
  }
}

function getArg(args: string[], flag: string): string | null {
  const idx = args.indexOf(flag);
  return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : null;
}

async function main() {
  const args = process.argv.slice(2);
  const mode = getArg(args, "--mode");
  const stateFile = getArg(args, "--state-file");

  if (!mode || !stateFile) {
    console.error("Missing required --mode or --state-file");
    process.exit(1);
  }

  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error("Missing DATABASE_URL");
    process.exit(1);
  }

  // 1. Payment confirmation real execution with injected crash (exit 77)
  if (mode === "payment-confirm-crash") {
    const orgId = getArg(args, "--org-id")!;
    const reqId = getArg(args, "--req-id")!;
    const userId = getArg(args, "--user-id") || "test_user";
    const paymentId = getArg(args, "--payment-id")!;
    const orderId = getArg(args, "--order-id") || undefined;
    const signature = getArg(args, "--signature") || undefined;
    const amountMinor = getArg(args, "--amount") ? parseInt(getArg(args, "--amount")!, 10) : undefined;
    const currency = getArg(args, "--currency") || "INR";

    const provider = new FileBackedMockProvider(stateFile, { crashOnUpdateSubscriptionCode: 77 });
    const service = new PlanChangeExecutionService(provider, "test_secret");

    await service.confirmPaymentAndExecute({
      organizationId: orgId,
      requestId: reqId,
      actorUserId: userId,
      payment: {
        paymentId,
        orderId,
        signature,
        amountMinor,
        currency,
      },
      source: "CHECKOUT_SIGNATURE",
    });

    process.exit(0);
  }

  // 2. Worker reconciliation real execution with injected crash (exit 78)
  if (mode === "worker-reconcile-crash") {
    const provider = new FileBackedMockProvider(stateFile, { crashOnFetchSubscriptionCode: 78 });
    const worker = new PlanChangeReconciliationWorker(provider, "test_secret");
    await worker.runOnce(10);
    process.exit(0);
  }

  // 3. Worker reconciliation clean run
  if (mode === "worker-reconcile-run") {
    const provider = new FileBackedMockProvider(stateFile, {});
    const worker = new PlanChangeReconciliationWorker(provider, "test_secret");
    const result = await worker.runOnce(10);
    console.log("__RESULT__" + JSON.stringify(result));
    process.exit(0);
  }

  // 3b. Worker reconciliation with barrier inside updateSubscription
  if (mode === "worker-reconcile-barrier") {
    const barrierFile = getArg(args, "--barrier-file")!;
    const provider = new FileBackedMockProvider(stateFile, {
      barrierFilePath: barrierFile,
    });
    const worker = new PlanChangeReconciliationWorker(provider, "test_secret");
    const result = await worker.runOnce(10);
    console.log("__RESULT__" + JSON.stringify(result));
    process.exit(0);
  }

  // 4. Scheduled downgrade real execution with injected crash (exit 79)
  if (mode === "downgrade-execute-crash") {
    const provider = new FileBackedMockProvider(stateFile, { crashOnUpdateSubscriptionCode: 79 });
    const service = new PlanChangeExecutionService(provider, "test_secret");
    await service.executeScheduledDowngrades();
    process.exit(0);
  }

  // 5. Scheduled downgrade clean resume
  if (mode === "downgrade-execute-resume") {
    const provider = new FileBackedMockProvider(stateFile, {});
    const service = new PlanChangeExecutionService(provider, "test_secret");
    const result = await service.executeScheduledDowngrades();
    console.log("__RESULT__" + JSON.stringify({ executed: result.executed }));
    process.exit(0);
  }

  // 6. Scheduled downgrade delayed (for concurrency testing)
  if (mode === "downgrade-execute-delayed") {
    const delay = parseInt(getArg(args, "--delay") || "5000", 10);
    const provider = new FileBackedMockProvider(stateFile, { delayUpdateSubscriptionMs: delay });
    const service = new PlanChangeExecutionService(provider, "test_secret");
    const result = await service.executeScheduledDowngrades();
    console.log("__RESULT__" + JSON.stringify({ executed: result.executed }));
    process.exit(0);
  }

  // 7. Scheduled downgrade with delay EXCEEDING lease duration, then exit after provider mutation
  // Used to test lease-expiry race: Process A acquires lease, starts slow provider update,
  // the lease expires while update is in-flight, then Process A exits with code 80 before
  // DB finalization. Process B should safely take over via expired lease acquisition.
  if (mode === "downgrade-execute-lease-expiry") {
    const delay = parseInt(getArg(args, "--delay") || "10000", 10);
    const provider = new FileBackedMockProvider(stateFile, {
      delayUpdateSubscriptionMs: delay,
      crashOnUpdateSubscriptionCode: 80, // Hard crash after provider mutation, before DB finalization
    });
    const leaseDurationMs = parseInt(process.env.PLAN_CHANGE_DOWNGRADE_LEASE_MS || "60000", 10);
    if (delay <= leaseDurationMs) {
      console.error(`WARN: Provider delay ${delay}ms must exceed lease duration ${leaseDurationMs}ms for lease-expiry test`);
    }
    const service = new PlanChangeExecutionService(provider, "test_secret");
    try {
      await service.executeScheduledDowngrades();
    } catch {
      // Expected: worker will crash at exit code 80 before we reach here
    }
    // This line is unreachable if crashOnUpdateSubscriptionCode fires
    process.exit(0);
  }

  // 8. Scheduled downgrade with barrier: Process A enters updateSubscription, signals barrier and pauses
  if (mode === "downgrade-execute-barrier") {
    const barrierFile = getArg(args, "--barrier-file")!;
    const provider = new FileBackedMockProvider(stateFile, {
      barrierFilePath: barrierFile,
    });
    const service = new PlanChangeExecutionService(provider, "test_secret");
    const result = await service.executeScheduledDowngrades();
    console.log("__RESULT__" + JSON.stringify({ executed: result.executed }));
    process.exit(0);
  }

  console.error(`Unknown mode: ${mode}`);
  process.exit(1);
}

main().catch((err) => {
  console.error("Worker error:", err);
  process.exit(1);
});
