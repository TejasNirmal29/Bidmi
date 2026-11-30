import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;
const databaseUrl = process.env.DATABASE_URL;
const pool = databaseUrl ? new Pool({ connectionString: databaseUrl }) : null;

after(async () => {
  await pool?.end();
});

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const workerScriptPath = path.resolve(currentDir, "plan-change-process-crash.worker.mts");

async function runChildWorker(args: string[], extraEnv: Record<string, string> = {}): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", workerScriptPath, ...args],
      {
        cwd: path.resolve(currentDir, "../../../.."),
        env: {
          ...process.env,
          NODE_ENV: "test",
          BILLING_PLAN_CHANGE_EXECUTION_ENABLED: "true",
          ...extraEnv,
        },
        stdio: ["ignore", "pipe", "pipe"],
      }
    );

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (d) => { stdout += d.toString(); });
    child.stderr.on("data", (d) => { stderr += d.toString(); });

    child.on("close", (code) => {
      resolve({ code, stdout, stderr });
    });
  });
}

function parseWorkerResult(stdout: string) {
  const line = stdout.split("\n").find((l) => l.includes("__RESULT__"));
  if (!line) throw new Error(`Could not find __RESULT__ in worker stdout: ${stdout}`);
  const jsonStr = line.slice(line.indexOf("__RESULT__") + "__RESULT__".length).trim();
  return JSON.parse(jsonStr);
}

test("Task 4 Process Crash Recovery: Payment confirmation crash followed by clean worker restart", { skip: !pool }, async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "bidmi-crash-test-"));
  const stateFile = path.join(tempDir, "provider-state.json");

  try {
    await pool!.query(`DELETE FROM plan_change_payment_operations WHERE true;`);
    await pool!.query(`DELETE FROM subscription_plan_change_requests WHERE true;`);

    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const now = new Date();
    const basicPlanId = randomUUID();
    const bizPlanId = randomUUID();
    const basicPriceId = randomUUID();
    const bizPriceId = randomUUID();
    const basicCode = `BSC_${suffix.slice(0, 6)}`;
    const bizCode = `BIZ_${suffix.slice(0, 6)}`;
    const basicRzpId = `plan_basic_${suffix}`;
    const bizRzpId = `plan_biz_${suffix}`;

    await pool!.query(
      `INSERT INTO plans (id, code, name, "isActive", "isInternal", "updatedAt") VALUES
       ($1, $2, 'Basic', true, false, $5),
       ($3, $4, 'Business', true, false, $5)
       ON CONFLICT (code) DO NOTHING`,
      [basicPlanId, basicCode, bizPlanId, bizCode, now]
    );

    await pool!.query(
      `INSERT INTO plan_prices (id, "planId", interval, "amountMinor", currency, "razorpayPlanId", "isApproved", "effectiveFrom", version, "updatedAt") VALUES
       ($1, $2, 'MONTH'::"BillingInterval", 100000, 'INR', $3, true, $4, 1, $4),
       ($5, $6, 'MONTH'::"BillingInterval", 250000, 'INR', $7, true, $4, 1, $4)
       ON CONFLICT ("planId", interval, version) DO NOTHING`,
      [basicPriceId, basicPlanId, basicRzpId, now, bizPriceId, bizPlanId, bizRzpId]
    );

    const orgId = `org_pc_${suffix}`;
    const subId = `sub_pc_${suffix}`;
    const reqId = `req_pc_${suffix}`;
    const opId = `op_pc_${suffix}`;
    const orderId = `order_pc_${suffix}`;
    const payId = `pay_pc_${suffix}`;
    const rzpSubId = `sub_pc_${suffix}`;
    const customerId = randomUUID();

    await pool!.query(`
      INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
      VALUES ($1, $2, $3, $4, true, NOW())
    `, [orgId, `Org ${suffix}`, `org-${suffix}`, basicPlanId]);

    await pool!.query(`
      INSERT INTO billing_customers (id, "organizationId", "updatedAt")
      VALUES ($1, $2, NOW())
    `, [customerId, orgId]);

    await pool!.query(`
      INSERT INTO organization_subscriptions (id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status, "razorpaySubscriptionId", "currentPeriodStart", "currentPeriodEnd", "createdAt", "updatedAt")
      VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus", $6, NOW(), NOW() + interval '30 days', NOW(), NOW())
    `, [subId, orgId, customerId, basicPriceId, `sub-idem-${suffix}`, rzpSubId]);

    await pool!.query(`
      INSERT INTO subscription_plan_change_requests (
        id, "organizationId", "subscriptionId", "requestedByUserId",
        "fromPlanPriceId", "toPlanPriceId", "idempotencyKey", "status",
        "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, 'APPROVED',
        NOW(), NOW()
      )
    `, [reqId, orgId, subId, `user-${suffix}`, basicPriceId, bizPriceId, `req-idem-${suffix}`]);

    await pool!.query(`
      INSERT INTO plan_change_payment_operations (
        id, "planChangeRequestId", "organizationId", "subscriptionId", "planPriceId",
        "amountMinor", currency, "expiresAt",
        "providerOrderId", "paymentId", status, "idempotencyKey",
        "attemptCount", "nextAttemptAt", "leaseToken", "leaseExpiresAt",
        "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5,
        250000, 'INR', NOW() + interval '1 hour',
        $6, $7, 'AUTHORIZATION_PENDING', $8,
        0, NULL, NULL, NULL,
        NOW(), NOW()
      )
    `, [opId, reqId, orgId, subId, bizPriceId, orderId, payId, `op-idem-${suffix}`]);

    // Persist mock provider state
    const providerState = {
      mutationCount: 0,
      payments: {
        [payId]: {
          id: payId,
          status: "captured",
          amount: 250000,
          currency: "INR",
          order_id: orderId,
          createdAt: new Date().toISOString(),
          capturedAt: new Date().toISOString(),
        },
      },
      subscriptions: {
        [rzpSubId]: {
          subscriptionId: rzpSubId,
          planId: basicRzpId,
          status: "active",
          currentPeriodStart: new Date().toISOString(),
          currentPeriodEnd: new Date(Date.now() + 30 * 86400000).toISOString(),
        },
      },
      orders: {
        [orderId]: {
          id: orderId,
          amount: 250000,
          currency: "INR",
          status: "paid",
        },
      },
    };
    await writeFile(stateFile, JSON.stringify(providerState, null, 2), "utf8");

    const crypto = await import("node:crypto");
    const signature = crypto.createHmac("sha256", "test_secret").update(`${orderId}|${payId}`).digest("hex");

    // 1. Process 1: Payment confirmation runs and crashes mid-execution
    const crashRes = await runChildWorker([
      "--mode", "payment-confirm-crash",
      "--state-file", stateFile,
      "--org-id", orgId,
      "--req-id", reqId,
      "--user-id", `user-${suffix}`,
      "--payment-id", payId,
      "--order-id", orderId,
      "--signature", signature,
      "--amount", "250000",
      "--currency", "INR",
    ]);
    assert.equal(crashRes.code, 77, `Process 1 must exit with code 77 from hard crash simulation: ${crashRes.stderr}`);

    // Verify DB state left in PROVIDER_UPDATE_PENDING with lease
    const midOp = await pool!.query(`SELECT status, "leaseToken" FROM plan_change_payment_operations WHERE id = $1`, [opId]);
    assert.equal(midOp.rows[0].status, "PROVIDER_UPDATE_PENDING");
    assert.ok(midOp.rows[0].leaseToken, "Process 1 must have persisted an active leaseToken in PostgreSQL");

    // Fast-forward lease expiry to simulate crash recovery window
    await pool!.query(`UPDATE plan_change_payment_operations SET "leaseExpiresAt" = NOW() - interval '1 second' WHERE id = $1`, [opId]);

    // 2. Process 2: Clean worker process starts up and reconciles
    const resumeRes = await runChildWorker([
      "--mode", "worker-reconcile-run",
      "--state-file", stateFile,
    ]);
    assert.equal(resumeRes.code, 0, `Process 2 must exit with code 0: ${resumeRes.stderr}`);
    const summary = parseWorkerResult(resumeRes.stdout);
    assert.equal(summary.succeeded, 1, "Process 2 must successfully reconcile the crashed operation");

    // 3. Verify converged state in PostgreSQL
    const finalOp = await pool!.query(`SELECT status, "leaseToken" FROM plan_change_payment_operations WHERE id = $1`, [opId]);
    assert.equal(finalOp.rows[0].status, "COMPLETED");
    assert.equal(finalOp.rows[0].leaseToken, null);

    const finalReq = await pool!.query(`SELECT status FROM subscription_plan_change_requests WHERE id = $1`, [reqId]);
    assert.equal(finalReq.rows[0].status, "COMPLETED");

    const finalSub = await pool!.query(`SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`, [subId]);
    assert.equal(finalSub.rows[0].planPriceId, bizPriceId, "Subscription must be upgraded to destination plan");

    // 4. Verify provider state file: exactly 1 mutation executed
    const finalProviderState = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(finalProviderState.mutationCount, 1, "Provider subscription must be mutated exactly once");
    assert.equal(finalProviderState.subscriptions[rzpSubId].planId, bizRzpId);

    // 5. Subsequent run: idempotent, 0 mutations
    const secondResumeRes = await runChildWorker([
      "--mode", "worker-reconcile-run",
      "--state-file", stateFile,
    ]);
    assert.equal(secondResumeRes.code, 0);
    const secondSummary = parseWorkerResult(secondResumeRes.stdout);
    assert.equal(secondSummary.processed, 0, "No duplicate processing on subsequent run");
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
});

test("Task 4 Process Crash Recovery: Worker crash while holding lease, lease fencing, and restart recovery", { skip: !pool }, async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "bidmi-worker-crash-test-"));
  const stateFile = path.join(tempDir, "provider-state.json");

  try {
    await pool!.query(`DELETE FROM plan_change_payment_operations WHERE true;`);
    await pool!.query(`DELETE FROM subscription_plan_change_requests WHERE true;`);

    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const now = new Date();
    const basicPlanId = randomUUID();
    const bizPlanId = randomUUID();
    const basicPriceId = randomUUID();
    const bizPriceId = randomUUID();
    const basicCode = `BSC_${suffix.slice(0, 6)}`;
    const bizCode = `BIZ_${suffix.slice(0, 6)}`;
    const basicRzpId = `plan_basic_${suffix}`;
    const bizRzpId = `plan_biz_${suffix}`;

    await pool!.query(
      `INSERT INTO plans (id, code, name, "isActive", "isInternal", "updatedAt") VALUES
       ($1, $2, 'Basic', true, false, $5),
       ($3, $4, 'Business', true, false, $5)
       ON CONFLICT (code) DO NOTHING`,
      [basicPlanId, basicCode, bizPlanId, bizCode, now]
    );

    await pool!.query(
      `INSERT INTO plan_prices (id, "planId", interval, "amountMinor", currency, "razorpayPlanId", "isApproved", "effectiveFrom", version, "updatedAt") VALUES
       ($1, $2, 'MONTH'::"BillingInterval", 100000, 'INR', $3, true, $4, 1, $4),
       ($5, $6, 'MONTH'::"BillingInterval", 250000, 'INR', $7, true, $4, 1, $4)
       ON CONFLICT ("planId", interval, version) DO NOTHING`,
      [basicPriceId, basicPlanId, basicRzpId, now, bizPriceId, bizPlanId, bizRzpId]
    );

    const orgId = `org_wc_${suffix}`;
    const subId = `sub_wc_${suffix}`;
    const reqId = `req_wc_${suffix}`;
    const opId = `op_wc_${suffix}`;
    const orderId = `order_wc_${suffix}`;
    const payId = `pay_wc_${suffix}`;
    const rzpSubId = `sub_wc_${suffix}`;
    const customerId = randomUUID();

    await pool!.query(`
      INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
      VALUES ($1, $2, $3, $4, true, NOW())
    `, [orgId, `Org ${suffix}`, `org-${suffix}`, basicPlanId]);

    await pool!.query(`
      INSERT INTO billing_customers (id, "organizationId", "updatedAt")
      VALUES ($1, $2, NOW())
    `, [customerId, orgId]);

    await pool!.query(`
      INSERT INTO organization_subscriptions (id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status, "razorpaySubscriptionId", "currentPeriodStart", "currentPeriodEnd", "createdAt", "updatedAt")
      VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus", $6, NOW(), NOW() + interval '30 days', NOW(), NOW())
    `, [subId, orgId, customerId, basicPriceId, `sub-idem-${suffix}`, rzpSubId]);

    await pool!.query(`
      INSERT INTO subscription_plan_change_requests (
        id, "organizationId", "subscriptionId", "requestedByUserId",
        "fromPlanPriceId", "toPlanPriceId", "idempotencyKey", "status",
        "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, 'APPROVED',
        NOW(), NOW()
      )
    `, [reqId, orgId, subId, `user-${suffix}`, basicPriceId, bizPriceId, `req-idem-${suffix}`]);

    await pool!.query(`
      INSERT INTO plan_change_payment_operations (
        id, "planChangeRequestId", "organizationId", "subscriptionId", "planPriceId",
        "amountMinor", currency, "expiresAt",
        "providerOrderId", "paymentId", status, "idempotencyKey",
        "attemptCount", "nextAttemptAt", "leaseToken", "leaseExpiresAt",
        "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5,
        250000, 'INR', NOW() + interval '1 hour',
        $6, $7, 'PROVIDER_UPDATE_PENDING', $8,
        0, NULL, NULL, NULL,
        NOW(), NOW()
      )
    `, [opId, reqId, orgId, subId, bizPriceId, orderId, payId, `op-idem-${suffix}`]);

    const providerState = {
      mutationCount: 0,
      payments: {
        [payId]: {
          id: payId,
          status: "captured",
          amount: 250000,
          currency: "INR",
          order_id: orderId,
          createdAt: new Date().toISOString(),
          capturedAt: new Date().toISOString(),
        },
      },
      subscriptions: {
        [rzpSubId]: {
          subscriptionId: rzpSubId,
          planId: basicRzpId,
          status: "active",
          currentPeriodStart: new Date().toISOString(),
          currentPeriodEnd: new Date(Date.now() + 30 * 86400000).toISOString(),
        },
      },
      orders: {
        [orderId]: {
          id: orderId,
          amount: 250000,
          currency: "INR",
          status: "paid",
        },
      },
    };
    await writeFile(stateFile, JSON.stringify(providerState, null, 2), "utf8");

    // 1. Process 1 acquires lease via real worker execution and crashes before finishing
    const crashWorkerRes = await runChildWorker([
      "--mode", "worker-reconcile-crash",
      "--state-file", stateFile,
    ]);
    assert.equal(crashWorkerRes.code, 78, `Process 1 must exit 78 from real worker crash: ${crashWorkerRes.stderr}`);

    // Verify DB still holds lease acquired by real worker
    const fencedOp = await pool!.query(`SELECT status, "leaseToken" FROM plan_change_payment_operations WHERE id = $1`, [opId]);
    assert.ok(fencedOp.rows[0].leaseToken, "Worker must have acquired real leaseToken in PostgreSQL");
    const activeLeaseToken = fencedOp.rows[0].leaseToken;

    // 2. Process 2 starts immediately while lease is active: fencing prevents touch
    const blockedWorkerRes = await runChildWorker([
      "--mode", "worker-reconcile-run",
      "--state-file", stateFile,
    ]);
    assert.equal(blockedWorkerRes.code, 0);
    const blockedSummary = parseWorkerResult(blockedWorkerRes.stdout);
    assert.equal(blockedSummary.processed, 0, "Active lease must fence out secondary worker process");

    // Verify DB still holds the exact same leaseToken
    const verifiedOp = await pool!.query(`SELECT status, "leaseToken" FROM plan_change_payment_operations WHERE id = $1`, [opId]);
    assert.equal(verifiedOp.rows[0].leaseToken, activeLeaseToken);

    // 3. Expire lease
    await pool!.query(`UPDATE plan_change_payment_operations SET "leaseExpiresAt" = NOW() - interval '1 second' WHERE id = $1`, [opId]);

    // 4. Process 3 starts: cleanly re-acquires expired lease and converges
    const recoveredWorkerRes = await runChildWorker([
      "--mode", "worker-reconcile-run",
      "--state-file", stateFile,
    ]);
    assert.equal(recoveredWorkerRes.code, 0);
    const recoveredSummary = parseWorkerResult(recoveredWorkerRes.stdout);
    assert.equal(recoveredSummary.succeeded, 1, "Clean restarted worker process must succeed");

    // Verify DB completion
    const finalOp = await pool!.query(`SELECT status, "leaseToken" FROM plan_change_payment_operations WHERE id = $1`, [opId]);
    assert.equal(finalOp.rows[0].status, "COMPLETED");
    assert.equal(finalOp.rows[0].leaseToken, null);
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
});

test("Task 4 Process Crash Recovery: Scheduled downgrade crash after provider update, restart recovery without duplicate mutations", { skip: !pool }, async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "bidmi-downgrade-crash-test-"));
  const stateFile = path.join(tempDir, "provider-state.json");

  try {
    await pool!.query(`DELETE FROM plan_change_payment_operations WHERE true;`);
    await pool!.query(`DELETE FROM subscription_plan_change_requests WHERE true;`);

    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const now = new Date();
    const basicPlanId = randomUUID();
    const bizPlanId = randomUUID();
    const basicPriceId = randomUUID();
    const bizPriceId = randomUUID();
    const basicCode = `BSC_${suffix.slice(0, 6)}`;
    const bizCode = `BIZ_${suffix.slice(0, 6)}`;
    const basicRzpId = `plan_basic_${suffix}`;
    const bizRzpId = `plan_biz_${suffix}`;

    await pool!.query(
      `INSERT INTO plans (id, code, name, "isActive", "isInternal", "updatedAt") VALUES
       ($1, $2, 'Basic', true, false, $5),
       ($3, $4, 'Business', true, false, $5)
       ON CONFLICT (code) DO NOTHING`,
      [basicPlanId, basicCode, bizPlanId, bizCode, now]
    );

    // Business is 250000, Basic is 100000 (Downgrade: Business -> Basic)
    await pool!.query(
      `INSERT INTO plan_prices (id, "planId", interval, "amountMinor", currency, "razorpayPlanId", "isApproved", "effectiveFrom", version, "updatedAt") VALUES
       ($1, $2, 'MONTH'::"BillingInterval", 100000, 'INR', $3, true, $4, 1, $4),
       ($5, $6, 'MONTH'::"BillingInterval", 250000, 'INR', $7, true, $4, 1, $4)
       ON CONFLICT ("planId", interval, version) DO NOTHING`,
      [basicPriceId, basicPlanId, basicRzpId, now, bizPriceId, bizPlanId, bizRzpId]
    );

    const orgId = `org_dc_${suffix}`;
    const subId = `sub_dc_${suffix}`;
    const reqId = `req_dc_${suffix}`;
    const rzpSubId = `rzp_sub_dc_${suffix}`;
    const customerId = randomUUID();

    await pool!.query(`
      INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
      VALUES ($1, $2, $3, $4, true, NOW())
    `, [orgId, `Org ${suffix}`, `org-${suffix}`, bizPlanId]);

    await pool!.query(`
      INSERT INTO billing_customers (id, "organizationId", "updatedAt")
      VALUES ($1, $2, NOW())
    `, [customerId, orgId]);

    // Current period end is in the past, so downgrade is ready for execution
    await pool!.query(`
      INSERT INTO organization_subscriptions (id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status, "razorpaySubscriptionId", "currentPeriodStart", "currentPeriodEnd", "createdAt", "updatedAt")
      VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus", $6, NOW() - interval '30 days', NOW() - interval '10 seconds', NOW(), NOW())
    `, [subId, orgId, customerId, bizPriceId, `sub-idem-${suffix}`, rzpSubId]);

    await pool!.query(`
      INSERT INTO subscription_plan_change_requests (
        id, "organizationId", "subscriptionId", "requestedByUserId",
        "fromPlanPriceId", "toPlanPriceId", "idempotencyKey", "status",
        "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, 'APPROVED',
        NOW(), NOW()
      )
    `, [reqId, orgId, subId, `user-${suffix}`, bizPriceId, basicPriceId, `req-idem-${suffix}`]);

    const providerState = {
      mutationCount: 0,
      payments: {},
      subscriptions: {
        [rzpSubId]: {
          subscriptionId: rzpSubId,
          planId: bizRzpId,
          status: "active",
          currentPeriodStart: new Date(Date.now() - 30 * 86400000).toISOString(),
          currentPeriodEnd: new Date(Date.now() - 10000).toISOString(),
        },
      },
      orders: {},
    };
    await writeFile(stateFile, JSON.stringify(providerState, null, 2), "utf8");

    // 1. Process 1: Executes downgrade, updates remote provider, and crashes with exit(79) before local commit
    const crashDowngradeRes = await runChildWorker([
      "--mode", "downgrade-execute-crash",
      "--state-file", stateFile,
    ]);
    assert.equal(crashDowngradeRes.code, 79, "Process 1 must exit 79 after provider mutation");

    // Verify provider was updated on disk
    const crashedProviderState = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(crashedProviderState.mutationCount, 1, "Process 1 must have mutated provider before crash");
    assert.equal(crashedProviderState.subscriptions[rzpSubId].planId, basicRzpId);

    // Verify DB request is in PROVIDER_UPDATE_PENDING or PROVIDER_CONFIRMED
    const midReq = await pool!.query(`SELECT status FROM subscription_plan_change_requests WHERE id = $1`, [reqId]);
    assert.ok(
      ["PROVIDER_UPDATE_PENDING", "PROVIDER_CONFIRMED"].includes(midReq.rows[0].status),
      `Request should be pending/confirmed, got ${midReq.rows[0].status}`
    );

    // Fast forward lease expiry to simulate crash recovery window
    await pool!.query(
      `UPDATE subscription_plan_change_requests SET "leaseExpiresAt" = NOW() - interval '1 second' WHERE id = $1`,
      [reqId]
    );

    // 2. Process 2: Clean restarted process resumes downgrade execution
    const resumeDowngradeRes = await runChildWorker([
      "--mode", "downgrade-execute-resume",
      "--state-file", stateFile,
    ]);
    assert.equal(resumeDowngradeRes.code, 0, `Process 2 must exit 0: ${resumeDowngradeRes.stderr}`);
    const resumeSummary = parseWorkerResult(resumeDowngradeRes.stdout);
    assert.equal(resumeSummary.executed, 1, "Process 2 must successfully resume and complete downgrade");

    // 3. Verify PostgreSQL converged to COMPLETED and local subscription updated to basicPriceId
    const finalReq = await pool!.query(`SELECT status FROM subscription_plan_change_requests WHERE id = $1`, [reqId]);
    assert.equal(finalReq.rows[0].status, "COMPLETED");

    const finalSub = await pool!.query(`SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`, [subId]);
    assert.equal(finalSub.rows[0].planPriceId, basicPriceId, "Subscription must be downgraded to Basic price");

    // 4. CRITICAL: Verify provider state was NOT mutated again (mutationCount STILL 1!)
    const resumedProviderState = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(resumedProviderState.mutationCount, 1, "CRITICAL: Provider mutation must be idempotent (exactly 1 mutation total across crash)");

    // 5. Subsequent run: 0 executed
    const secondDowngradeRes = await runChildWorker([
      "--mode", "downgrade-execute-resume",
      "--state-file", stateFile,
    ]);
    assert.equal(secondDowngradeRes.code, 0);
    const secondSummary = parseWorkerResult(secondDowngradeRes.stdout);
    assert.equal(secondSummary.executed, 0);
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
});

test("Task 4 Process Crash Recovery: Concurrent scheduled downgrade execution blocked by durable lease fencing across process boundaries", { skip: !pool }, async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "bidmi-downgrade-concurrent-test-"));
  const stateFile = path.join(tempDir, "provider-state.json");

  try {
    await pool!.query(`DELETE FROM plan_change_payment_operations WHERE true;`);
    await pool!.query(`DELETE FROM subscription_plan_change_requests WHERE true;`);

    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const now = new Date();
    const basicPlanId = randomUUID();
    const bizPlanId = randomUUID();
    const basicPriceId = randomUUID();
    const bizPriceId = randomUUID();
    const basicCode = `BSC_${suffix.slice(0, 6)}`;
    const bizCode = `BIZ_${suffix.slice(0, 6)}`;
    const basicRzpId = `plan_basic_${suffix}`;
    const bizRzpId = `plan_biz_${suffix}`;

    await pool!.query(
      `INSERT INTO plans (id, code, name, "isActive", "isInternal", "updatedAt") VALUES
       ($1, $2, 'Basic', true, false, $5),
       ($3, $4, 'Business', true, false, $5)
       ON CONFLICT (code) DO NOTHING`,
      [basicPlanId, basicCode, bizPlanId, bizCode, now]
    );

    await pool!.query(
      `INSERT INTO plan_prices (id, "planId", interval, "amountMinor", currency, "razorpayPlanId", "isApproved", "effectiveFrom", version, "updatedAt") VALUES
       ($1, $2, 'MONTH'::"BillingInterval", 100000, 'INR', $3, true, $4, 1, $4),
       ($5, $6, 'MONTH'::"BillingInterval", 250000, 'INR', $7, true, $4, 1, $4)
       ON CONFLICT ("planId", interval, version) DO NOTHING`,
      [basicPriceId, basicPlanId, basicRzpId, now, bizPriceId, bizPlanId, bizRzpId]
    );

    const orgId = `org_cc_${suffix}`;
    const subId = `sub_cc_${suffix}`;
    const reqId = `req_cc_${suffix}`;
    const rzpSubId = `sub_cc_${suffix}`;
    const customerId = randomUUID();

    await pool!.query(`
      INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
      VALUES ($1, $2, $3, $4, true, NOW())
    `, [orgId, `Org ${suffix}`, `org-${suffix}`, bizPlanId]);

    await pool!.query(`
      INSERT INTO billing_customers (id, "organizationId", "updatedAt")
      VALUES ($1, $2, NOW())
    `, [customerId, orgId]);

    await pool!.query(`
      INSERT INTO organization_subscriptions (id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status, "razorpaySubscriptionId", "currentPeriodStart", "currentPeriodEnd", "createdAt", "updatedAt")
      VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus", $6, NOW() - interval '30 days', NOW() - interval '1 second', NOW(), NOW())
    `, [subId, orgId, customerId, bizPriceId, `sub-idem-${suffix}`, rzpSubId]);

    await pool!.query(`
      INSERT INTO subscription_plan_change_requests (
        id, "organizationId", "subscriptionId", "requestedByUserId",
        "fromPlanPriceId", "toPlanPriceId", "idempotencyKey", "status",
        "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, 'SCHEDULED',
        NOW(), NOW()
      )
    `, [reqId, orgId, subId, `user-${suffix}`, bizPriceId, basicPriceId, `req-idem-${suffix}`]);

    const providerState = {
      mutationCount: 0,
      payments: {},
      subscriptions: {
        [rzpSubId]: {
          subscriptionId: rzpSubId,
          planId: bizRzpId,
          status: "active",
          currentPeriodStart: new Date(Date.now() - 30 * 86400000).toISOString(),
          currentPeriodEnd: new Date().toISOString(),
        },
      },
      orders: {},
    };
    await writeFile(stateFile, JSON.stringify(providerState, null, 2), "utf8");

    // 1. Process 1 starts downgrade with a 2-second in-flight provider delay
    const p1Promise = runChildWorker([
      "--mode", "downgrade-execute-delayed",
      "--state-file", stateFile,
      "--delay", "2000",
    ]);

    // Give Process 1 a brief moment (500ms) to acquire the durable lease
    await new Promise((r) => setTimeout(r, 500));

    // 2. Process 2 attempts concurrent downgrade while Process 1 holds the lease
    const p2Res = await runChildWorker([
      "--mode", "downgrade-execute-resume",
      "--state-file", stateFile,
    ]);
    assert.equal(p2Res.code, 0);
    const p2Summary = parseWorkerResult(p2Res.stdout);
    assert.equal(p2Summary.executed, 0, "Process 2 must be safely fenced out while Process 1 holds active lease");

    // Wait for Process 1 to complete
    const p1Res = await p1Promise;
    assert.equal(p1Res.code, 0);
    const p1Summary = parseWorkerResult(p1Res.stdout);
    assert.equal(p1Summary.executed, 1, "Process 1 must successfully complete downgrade execution");

    // Verify DB converged and exactly 1 mutation executed
    const finalReq = await pool!.query(`SELECT status FROM subscription_plan_change_requests WHERE id = $1`, [reqId]);
    assert.equal(finalReq.rows[0].status, "COMPLETED");

    const finalState = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(finalState.mutationCount, 1, "CRITICAL: Provider subscription must be mutated exactly once under concurrency");
    assert.equal(finalState.subscriptions[rzpSubId].planId, basicRzpId);
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
});

/**
 * Task 5 — Lease-Expiry Race: Provider call blocked across lease expiry, then Process B takeover.
 *
 * Scenario:
 * 1. Process A acquires a 2-second lease and starts a provider update with a 5-second delay.
 * 2. The lease expires (after 2s) while Process A's provider HTTP call is still in-flight.
 * 3. Process A's provider update completes, it crashes (exit 80) before DB finalization.
 * 4. Process B attempts to acquire the lease — it should succeed because the lease has expired.
 * 5. Process B reads the provider snapshot: subscription is ALREADY on the destination plan.
 * 6. Process B detects the already-applied change and completes WITHOUT issuing a second mutation.
 * 7. Assert: mutationCount === 1 (exactly one provider mutation).
 * 8. Assert: final DB status is COMPLETED.
 *
 * DOCUMENTED LIMITATION:
 * PostgreSQL lease fencing (token + fencing generation) prevents duplicate LOCAL finalization
 * (DB writes) across process boundaries. It cannot cancel an already-issued external Razorpay
 * HTTP PATCH/PUT that is in-flight when a lease expires. If Process A's HTTP call completes at
 * Razorpay but A crashes before persisting, Process B reads the provider snapshot, detects the
 * already-applied change via planId comparison, and completes without re-issuing the mutation.
 * This is safe idempotent reconciliation, not guaranteed exactly-once provider calls.
 */
test("Task 5 Lease-Expiry Race: Provider call blocked across lease expiry, Process B takes over without duplicate mutation", { skip: !pool }, async () => {
  // Use a 2-second lease (configurable via PLAN_CHANGE_DOWNGRADE_LEASE_MS=2000)
  // so the test does not take 60 seconds
  const LEASE_MS = 2000;

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "bidmi-lease-expiry-test-"));
  const stateFile = path.join(tempDir, "provider-state.json");

  try {
    await pool!.query(`DELETE FROM plan_change_payment_operations WHERE true;`);
    await pool!.query(`DELETE FROM subscription_plan_change_requests WHERE true;`);

    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const now = new Date();
    const basicPlanId = randomUUID();
    const bizPlanId = randomUUID();
    const basicPriceId = randomUUID();
    const bizPriceId = randomUUID();
    const basicCode = `BSC_${suffix.slice(0, 6)}`;
    const bizCode = `BIZ_${suffix.slice(0, 6)}`;
    const basicRzpId = `plan_basic_${suffix}`;
    const bizRzpId = `plan_biz_${suffix}`;

    await pool!.query(
      `INSERT INTO plans (id, code, name, "isActive", "isInternal", "updatedAt") VALUES
       ($1, $2, 'Basic', true, false, $5),
       ($3, $4, 'Business', true, false, $5)
       ON CONFLICT (code) DO NOTHING`,
      [basicPlanId, basicCode, bizPlanId, bizCode, now]
    );

    await pool!.query(
      `INSERT INTO plan_prices (id, "planId", interval, "amountMinor", currency, "razorpayPlanId", "isApproved", "effectiveFrom", version, "updatedAt") VALUES
       ($1, $2, 'MONTH'::"BillingInterval", 100000, 'INR', $3, true, $4, 1, $4),
       ($5, $6, 'MONTH'::"BillingInterval", 250000, 'INR', $7, true, $4, 1, $4)
       ON CONFLICT ("planId", interval, version) DO NOTHING`,
      [basicPriceId, basicPlanId, basicRzpId, now, bizPriceId, bizPlanId, bizRzpId]
    );

    const orgId = `org_lease_${suffix}`;
    const subId = `sub_lease_${suffix}`;
    const reqId = `req_lease_${suffix}`;
    const rzpSubId = `sub_lease_${suffix}`;
    const customerId = randomUUID();

    await pool!.query(`
      INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
      VALUES ($1, $2, $3, $4, true, NOW())
      ON CONFLICT DO NOTHING
    `, [orgId, `Lease Expiry Test Org ${suffix}`, `lease-expiry-org-${suffix}`, bizPlanId]);

    await pool!.query(`
      INSERT INTO billing_customers (id, "organizationId", "razorpayCustomerId", "updatedAt")
      VALUES ($1, $2, $3, NOW())
      ON CONFLICT DO NOTHING
    `, [customerId, orgId, `cust_lease_${suffix}`]);

    await pool!.query(`
      INSERT INTO organization_subscriptions (id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status, "razorpaySubscriptionId", "currentPeriodStart", "currentPeriodEnd", "createdAt", "updatedAt")
      VALUES ($1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus", $6, NOW() - interval '30 days', NOW() - interval '1 second', NOW(), NOW())
    `, [subId, orgId, customerId, bizPriceId, `sub-idem-lease-${suffix}`, rzpSubId]);

    // fromPlanPriceId = bizPriceId (source), toPlanPriceId = basicPriceId (destination)
    await pool!.query(`
      INSERT INTO subscription_plan_change_requests (
        id, "organizationId", "subscriptionId", "requestedByUserId",
        "fromPlanPriceId", "toPlanPriceId", "idempotencyKey", "status",
        "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, 'SCHEDULED',
        NOW(), NOW()
      )
    `, [reqId, orgId, subId, `user-lease-${suffix}`, bizPriceId, basicPriceId, `req-idem-lease-${suffix}`]);

    // Initial provider state: subscription is on Business (source) plan
    const providerState = {
      mutationCount: 0,
      payments: {},
      subscriptions: {
        [rzpSubId]: {
          subscriptionId: rzpSubId,
          planId: bizRzpId,
          status: "active",
          currentPeriodStart: new Date(Date.now() - 30 * 86400000).toISOString(),
          currentPeriodEnd: new Date().toISOString(),
        },
      },
      orders: {},
    };
    await writeFile(stateFile, JSON.stringify(providerState, null, 2), "utf8");

    // Process A: lease=1.5s, provider delay=3s (exceeds lease duration), crashes (exit 80) AFTER provider mutation
    // This reproduces: A acquires lease -> heartbeat interrupted -> external HTTP call outlasts lease ->
    // A's external mutation succeeds at provider -> A crashes before DB finalization with lease already expired.
    const LEASE_MS = 1500;
    const p1Res = await runChildWorker(
      [
        "--mode", "downgrade-execute-lease-expiry",
        "--state-file", stateFile,
        "--delay", "3000",
      ],
      {
        PLAN_CHANGE_DOWNGRADE_LEASE_MS: String(LEASE_MS),
        DISABLE_DOWNGRADE_LEASE_HEARTBEAT: "true",
      }
    );

    // Process A must have crashed (exit 80) immediately after provider mutation
    assert.equal(
      p1Res.code,
      80,
      `Process A expected exit 80 (crash after mutation), got ${p1Res.code}\nstdout: ${p1Res.stdout}\nstderr: ${p1Res.stderr}`
    );

    // Verify provider mutation occurred once before Process A crashed
    const intermediateState = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(intermediateState.mutationCount, 1, "Process A must have mutated provider subscription exactly once before crash");

    // Process B: takes over after Process A crashed with an already-expired lease
    // Process B should acquire the expired lease, pre-read the provider snapshot,
    // detect that the subscription is ALREADY on the destination plan, and complete
    // without issuing a duplicate provider update.
    const p2Res = await runChildWorker(
      [
        "--mode", "downgrade-execute-resume",
        "--state-file", stateFile,
      ],
      { PLAN_CHANGE_DOWNGRADE_LEASE_MS: String(LEASE_MS) }
    );

    // Process B must succeed
    assert.equal(p2Res.code, 0, `Process B expected exit 0\nstdout: ${p2Res.stdout}\nstderr: ${p2Res.stderr}`);
    const p2Summary = parseWorkerResult(p2Res.stdout);
    assert.equal(p2Summary.executed, 1, "Process B must execute and finalize the downgrade without re-mutating provider");

    // Read final provider state
    const finalState = JSON.parse(await readFile(stateFile, "utf8"));

    // CRITICAL: Provider must be on the destination plan exactly once
    assert.equal(
      finalState.subscriptions[rzpSubId].planId,
      basicRzpId,
      "Provider subscription must be on destination (Basic) plan after lease-expiry takeover"
    );
    assert.equal(
      finalState.mutationCount,
      1,
      "CRITICAL: Provider mutation count must remain exactly 1 — no duplicate external mutations on takeover"
    );

    // DB must have converged to COMPLETED
    const finalReq = await pool!.query(`SELECT status FROM subscription_plan_change_requests WHERE id = $1`, [reqId]);
    assert.equal(
      finalReq.rows[0].status,
      "COMPLETED",
      "DB status must be COMPLETED after Process B detects and records the already-applied provider change"
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
});

test("Task 3 Concurrency Barrier: Process A blocked in-flight, lease expires, Process B acquires lease, reads source plan, and blocks duplicate mutation", { skip: !pool }, async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "bidmi-barrier-test-"));
  const stateFile = path.join(tempDir, "provider-state.json");
  const barrierFile = path.join(tempDir, "barrier.json");

  try {
    await pool!.query(`DELETE FROM plan_change_payment_operations WHERE true;`);
    await pool!.query(`DELETE FROM subscription_plan_change_requests WHERE true;`);

    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const now = new Date();
    const basicPlanId = randomUUID();
    const bizPlanId = randomUUID();
    const basicPriceId = randomUUID();
    const bizPriceId = randomUUID();
    const basicCode = `BSC_${suffix.slice(0, 6)}`;
    const bizCode = `BIZ_${suffix.slice(0, 6)}`;
    const basicRzpId = `plan_basic_${suffix}`;
    const bizRzpId = `plan_biz_${suffix}`;

    await pool!.query(
      `INSERT INTO plans (id, code, name, "isActive", "isInternal", "updatedAt") VALUES
       ($1, $2, 'Basic', true, false, $5),
       ($3, $4, 'Business', true, false, $5)
       ON CONFLICT (code) DO NOTHING`,
      [basicPlanId, basicCode, bizPlanId, bizCode, now]
    );

    await pool!.query(
      `INSERT INTO plan_prices (id, "planId", interval, "amountMinor", currency, "razorpayPlanId", "isApproved", "effectiveFrom", version, "updatedAt") VALUES
       ($1, $2, 'MONTH'::"BillingInterval", 100000, 'INR', $3, true, $4, 1, $4),
       ($5, $6, 'MONTH'::"BillingInterval", 250000, 'INR', $7, true, $4, 1, $4)
       ON CONFLICT ("planId", interval, version) DO NOTHING`,
      [basicPriceId, basicPlanId, basicRzpId, now, bizPriceId, bizPlanId, bizRzpId]
    );

    const orgId = `org_bar_${suffix}`;
    const subId = `sub_bar_${suffix}`;
    const reqId = `req_bar_${suffix}`;
    const rzpSubId = `sub_bar_${suffix}`;

    await pool!.query(`
      INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
      VALUES ($1, $2, $3, $4, true, NOW())
    `, [orgId, `Org Barrier ${suffix}`, `org-bar-${suffix}`, bizPlanId]);

    const customerId = randomUUID();
    await pool!.query(`
      INSERT INTO billing_customers (id, "organizationId", "razorpayCustomerId", "updatedAt")
      VALUES ($1, $2, $3, NOW())
      ON CONFLICT DO NOTHING
    `, [customerId, orgId, `cust_bar_${suffix}`]);

    await pool!.query(`
      INSERT INTO organization_subscriptions (
        id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status,
        "currentPeriodStart", "currentPeriodEnd", "cancelAtPeriodEnd",
        "razorpaySubscriptionId", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus",
        NOW() - interval '30 days', NOW() - interval '5 seconds', false,
        $6, NOW(), NOW()
      )
    `, [subId, orgId, customerId, bizPriceId, `sub-idem-bar-${suffix}`, rzpSubId]);

    // Insert scheduled downgrade request
    await pool!.query(`
      INSERT INTO subscription_plan_change_requests (
        id, "organizationId", "subscriptionId", "requestedByUserId",
        "fromPlanPriceId", "toPlanPriceId", "idempotencyKey", status,
        "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4,
        $5, $6, $7, 'SCHEDULED',
        NOW(), NOW()
      )
    `, [reqId, orgId, subId, `user-bar-${suffix}`, bizPriceId, basicPriceId, `req-idem-bar-${suffix}`]);

    // Initial provider state: subscription is on Business (source) plan
    const providerState = {
      mutationCount: 0,
      payments: {},
      subscriptions: {
        [rzpSubId]: {
          subscriptionId: rzpSubId,
          planId: bizRzpId,
          status: "active",
          currentPeriodStart: new Date(Date.now() - 30 * 86400000).toISOString(),
          currentPeriodEnd: new Date().toISOString(),
        },
      },
      orders: {},
    };
    await writeFile(stateFile, JSON.stringify(providerState, null, 2), "utf8");
    await writeFile(barrierFile, JSON.stringify({ updateStarted: false, release: false }), "utf8");

    // Process A: lease=1.2s, blocked on barrier inside updateSubscription, heartbeat disabled
    const LEASE_MS = 1200;
    const p1Promise = runChildWorker(
      [
        "--mode", "downgrade-execute-barrier",
        "--state-file", stateFile,
        "--barrier-file", barrierFile,
      ],
      {
        PLAN_CHANGE_DOWNGRADE_LEASE_MS: String(LEASE_MS),
        DISABLE_DOWNGRADE_LEASE_HEARTBEAT: "true",
      }
    );

    // Wait until Process A enters updateSubscription and hits the barrier
    let started = false;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try {
        const barrierContent = JSON.parse(await readFile(barrierFile, "utf8"));
        if (barrierContent.updateStarted) {
          started = true;
          break;
        }
      } catch {}
    }
    assert.equal(started, true, "Process A must have entered updateSubscription and signaled barrier");

    // Verify Process A claimed lease and set PROVIDER_UPDATE_PENDING in DB
    const reqDuringA = await pool!.query<{ status: string; leaseToken: string }>(
      `SELECT status, "leaseToken" FROM subscription_plan_change_requests WHERE id = $1`,
      [reqId]
    );
    assert.equal(reqDuringA.rows[0]?.status, "PROVIDER_UPDATE_PENDING", "Process A must have set PROVIDER_UPDATE_PENDING");

    // Wait for Process A's lease to expire (heartbeat is disabled)
    await new Promise((r) => setTimeout(r, 1600));

    // Spawn Process B while Process A is STILL blocked at the barrier
    // Process B should acquire the expired lease, pre-read the provider snapshot (which is STILL source plan),
    // detect that a mutation was ALREADY in flight (wasAlreadyProviderUpdatePending),
    // and REFUSE to call updateSubscription (fail closed to RECONCILIATION_REQUIRED).
    const p2Res = await runChildWorker(
      [
        "--mode", "downgrade-execute-resume",
        "--state-file", stateFile,
      ],
      { PLAN_CHANGE_DOWNGRADE_LEASE_MS: String(LEASE_MS) }
    );

    assert.equal(p2Res.code, 0, `Process B expected exit 0, got ${p2Res.code}\nstdout: ${p2Res.stdout}\nstderr: ${p2Res.stderr}`);

    // Verify provider state while Process A is still paused:
    // Process B MUST NOT have mutated the provider! mutationCount must be 0!
    const stateWhileBlocked = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(
      stateWhileBlocked.mutationCount,
      0,
      "CRITICAL: Process B must NOT issue a provider mutation while Process A's mutation is in flight"
    );
    assert.equal(
      stateWhileBlocked.subscriptions[rzpSubId].planId,
      bizRzpId,
      "Provider subscription must still be on source plan (Process B did not touch it)"
    );

    // Verify Process B set RECONCILIATION_REQUIRED in DB
    const reqDuringB = await pool!.query<{ status: string }>(
      `SELECT status FROM subscription_plan_change_requests WHERE id = $1`,
      [reqId]
    );
    assert.equal(
      reqDuringB.rows[0]?.status,
      "RECONCILIATION_REQUIRED",
      "Process B must transition request to RECONCILIATION_REQUIRED to prevent duplicate mutation"
    );

    // 3. Spawn Process C while Process A is STILL blocked at the barrier
    // Process C retries/reclaims: sees that mutation was already dispatched (mutationDispatchedAt != null),
    // pre-reads provider (which is still on source plan), and MUST NOT call updateSubscription.
    const p3Res = await runChildWorker(
      [
        "--mode", "downgrade-execute-resume",
        "--state-file", stateFile,
      ],
      { PLAN_CHANGE_DOWNGRADE_LEASE_MS: String(LEASE_MS) }
    );
    assert.equal(p3Res.code, 0, `Process C expected exit 0, got ${p3Res.code}\nstdout: ${p3Res.stdout}\nstderr: ${p3Res.stderr}`);

    // Verify provider state while Process A is STILL blocked:
    // Process C MUST NOT have mutated the provider! mutationCount must STILL be 0 across A, B, and C!
    const stateWhileCBlocked = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(
      stateWhileCBlocked.mutationCount,
      0,
      "CRITICAL: Process C must NOT issue a provider mutation while Process A's mutation is in flight"
    );
    assert.equal(
      stateWhileCBlocked.subscriptions[rzpSubId].planId,
      bizRzpId,
      "Provider subscription must still be on source plan across A, B, and C"
    );

    // 4. Now release the barrier for Process A
    await writeFile(barrierFile, JSON.stringify({ updateStarted: true, release: true }), "utf8");
    const p1Res = await p1Promise;
    assert.equal(p1Res.code, 0, `Process A expected exit 0 after barrier release\nstdout: ${p1Res.stdout}\nstderr: ${p1Res.stderr}`);

    // Process A's mutation has now landed in the provider state
    const stateAfterA = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(
      stateAfterA.mutationCount,
      1,
      "Process A completed mutation count must be exactly 1"
    );
    assert.equal(
      stateAfterA.subscriptions[rzpSubId].planId,
      basicRzpId,
      "Provider subscription must now be on destination (Basic) plan after Process A completed"
    );

    // 5. Now run recovery/reconciliation worker (Process D)
    // Process D pre-reads provider snapshot, sees destination plan already applied, and finalizes DB to COMPLETED
    const p4Res = await runChildWorker(
      [
        "--mode", "downgrade-execute-resume",
        "--state-file", stateFile,
      ],
      { PLAN_CHANGE_DOWNGRADE_LEASE_MS: String(LEASE_MS) }
    );
    assert.equal(p4Res.code, 0, `Process D expected exit 0\nstdout: ${p4Res.stdout}\nstderr: ${p4Res.stderr}`);

    // Final assertions:
    const finalState = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(
      finalState.mutationCount,
      1,
      "CRITICAL: Provider mutation count must remain EXACTLY 1 — zero duplicate provider mutations across overlapping workers A, B, C, D"
    );
    assert.equal(
      finalState.subscriptions[rzpSubId].planId,
      basicRzpId,
      "Provider subscription must be on destination plan"
    );

    const finalReq = await pool!.query<{ status: string }>(
      `SELECT status FROM subscription_plan_change_requests WHERE id = $1`,
      [reqId]
    );
    assert.equal(
      finalReq.rows[0]?.status,
      "COMPLETED",
      "DB status must have converged to COMPLETED"
    );

    // Assert local subscription and entitlement consistency
    const finalSub = await pool!.query<{ planPriceId: string }>(
      `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
      [subId]
    );
    assert.equal(
      finalSub.rows[0]?.planPriceId,
      basicPriceId,
      "Subscription planPriceId must be updated to destination (Basic) plan price"
    );

    const finalOrg = await pool!.query<{ planId: string }>(
      `SELECT "planId" FROM organizations WHERE id = $1`,
      [orgId]
    );
    assert.equal(
      finalOrg.rows[0]?.planId,
      basicPlanId,
      "Organization planId must be updated to destination (Basic) plan"
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
});

test("Process crash: upgrade reconciliation worker in-flight mutation hold prevents duplicate mutation across overlapping workers A, B, and C", { skip: !pool }, async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "bidmi-upg-barrier-"));
  const stateFile = path.join(tempDir, "provider-state.json");
  const barrierFile = path.join(tempDir, "barrier.json");

  try {
    const suffix = randomUUID().replace(/-/g, "").slice(0, 8);
    const orgId = `org_upg_${suffix}`;
    const subId = `sub_upg_${suffix}`;
    const customerId = randomUUID();
    const rzpSubId = `sub_upg_${suffix}`;
    const now = new Date();
    const basicPlanId = randomUUID();
    const bizPlanId = randomUUID();
    const basicPriceId = randomUUID();
    const bizPriceId = randomUUID();
    const basicCode = `BSC_${suffix.slice(0, 6)}`;
    const bizCode = `BIZ_${suffix.slice(0, 6)}`;
    const basicRzpId = `plan_basic_${suffix}`;
    const bizRzpId = `plan_biz_${suffix}`;

    await pool!.query(
      `INSERT INTO plans (id, code, name, "isActive", "isInternal", "updatedAt") VALUES
       ($1, $2, 'Basic', true, false, $5),
       ($3, $4, 'Business', true, false, $5)
       ON CONFLICT (code) DO NOTHING`,
      [basicPlanId, basicCode, bizPlanId, bizCode, now]
    );

    await pool!.query(
      `INSERT INTO plan_prices (id, "planId", interval, "amountMinor", currency, "razorpayPlanId", "isApproved", "effectiveFrom", version, "updatedAt") VALUES
       ($1, $2, 'MONTH'::"BillingInterval", 100000, 'INR', $3, true, $4, 1, $4),
       ($5, $6, 'MONTH'::"BillingInterval", 250000, 'INR', $7, true, $4, 1, $4)
       ON CONFLICT ("planId", interval, version) DO NOTHING`,
      [basicPriceId, basicPlanId, basicRzpId, now, bizPriceId, bizPlanId, bizRzpId]
    );

    await pool!.query(`
      INSERT INTO organizations (id, name, slug, "planId", "billingEnforced", "updatedAt")
      VALUES ($1, $2, $3, $4, true, NOW())
    `, [orgId, `Org Upg ${suffix}`, `org-upg-${suffix}`, basicPlanId]);

    await pool!.query(`
      INSERT INTO billing_customers (id, "organizationId", "updatedAt")
      VALUES ($1, $2, NOW())
    `, [customerId, orgId]);

    await pool!.query(`
      INSERT INTO organization_subscriptions (
        id, "organizationId", "billingCustomerId", "planPriceId", "idempotencyKey", status,
        "razorpaySubscriptionId", "currentPeriodStart", "currentPeriodEnd", "createdAt", "updatedAt"
      ) VALUES (
        $1, $2, $3, $4, $5, 'ACTIVE'::"BillingSubscriptionStatus",
        $6, NOW() - interval '10 days', NOW() + interval '20 days', NOW(), NOW()
      )
    `, [subId, orgId, customerId, basicPriceId, `sub-idem-upg-${suffix}`, rzpSubId]);

    const reqId = randomUUID();
    await pool!.query(
      `INSERT INTO subscription_plan_change_requests
         (id, "organizationId", "subscriptionId", "fromPlanPriceId", "toPlanPriceId", "requestedByUserId", "idempotencyKey", status, "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'APPROVED', NOW(), NOW())`,
      [reqId, orgId, subId, basicPriceId, bizPriceId, `user-${randomUUID().slice(0, 8)}`, `req-key-${randomUUID()}`]
    );

    const opId = randomUUID();
    const orderId = `order_${randomUUID().slice(0, 8)}`;
    const payId = `pay_${randomUUID().slice(0, 8)}`;

    await pool!.query(
      `INSERT INTO plan_change_payment_operations
         (id, "organizationId", "planChangeRequestId", "subscriptionId", "planPriceId", "amountMinor", currency,
          "providerOrderId", "idempotencyKey", status, "paymentId", "expiresAt", "captureProvenAt", "captureEvidenceSource",
          "leaseToken", "leaseExpiresAt", "createdAt", "updatedAt")
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'RECONCILIATION_REQUIRED', $10, NOW() + interval '30 minutes', NOW(), 'IN_WINDOW_OBSERVATION',
               NULL, NULL, NOW(), NOW() - interval '30 seconds')`,
      [
        opId, orgId, reqId, subId, bizPriceId, 250000, 'INR',
        orderId, `op-key-${randomUUID()}`, payId,
      ]
    );

    const providerState = {
      mutationCount: 0,
      subscriptions: {
        [rzpSubId]: {
          id: rzpSubId,
          subscriptionId: rzpSubId,
          planId: basicRzpId, // Provider is on source (Basic) plan
          status: "active",
          currentPeriodStart: new Date(Date.now() - 30 * 86400000).toISOString(),
          currentPeriodEnd: new Date(Date.now() + 30 * 86400000).toISOString(),
        },
      },
      payments: {
        [payId]: {
          id: payId,
          status: "captured",
          amount: 250000,
          currency: "INR",
          order_id: orderId,
          createdAt: now.toISOString(),
          capturedAt: now.toISOString(),
        },
      },
      orders: {
        [orderId]: {
          id: orderId,
          amount: 250000,
          currency: "INR",
          status: "paid",
        },
      },
    };
    await writeFile(stateFile, JSON.stringify(providerState, null, 2), "utf8");
    await writeFile(barrierFile, JSON.stringify({ updateStarted: false, release: false }), "utf8");

    // 1. Process A: starts reconciliation with barrier inside updateSubscription
    const p1Promise = runChildWorker(
      [
        "--mode", "worker-reconcile-barrier",
        "--state-file", stateFile,
        "--barrier-file", barrierFile,
      ],
      {}
    );

    // Wait until Process A enters updateSubscription and hits the barrier
    let started = false;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 100));
      try {
        const barrierContent = JSON.parse(await readFile(barrierFile, "utf8"));
        if (barrierContent.updateStarted) {
          started = true;
          break;
        }
      } catch {}
    }
    assert.equal(started, true, "Process A must have entered updateSubscription and signaled barrier");

    // Verify Process A recorded mutation intent in DB
    const opDuringA = await pool!.query<{ status: string; mutationDispatchedAt: Date | null; failureReason: string | null }>(
      `SELECT status, "mutationDispatchedAt", "failureReason" FROM plan_change_payment_operations WHERE id = $1`,
      [opId]
    );
    assert.equal(opDuringA.rows[0]?.status, "PROVIDER_UPDATE_PENDING", "Process A must have set PROVIDER_UPDATE_PENDING");
    assert.ok(opDuringA.rows[0]?.mutationDispatchedAt, "Process A must have persisted mutationDispatchedAt");

    // Expire Process A's lease in DB
    await pool!.query(
      `UPDATE plan_change_payment_operations SET "leaseExpiresAt" = NOW() - interval '1 second' WHERE id = $1`,
      [opId]
    );

    // 2. Spawn Process B while Process A is STILL blocked at the barrier
    // Process B should acquire the expired lease, see mutationDispatchedAt is NOT null,
    // pre-read provider (still on Basic plan), and REFUSE to call updateSubscription!
    const p2Res = await runChildWorker(
      [
        "--mode", "worker-reconcile-run",
        "--state-file", stateFile,
      ],
      {}
    );
    assert.equal(p2Res.code, 0, `Process B expected exit 0, got ${p2Res.code}\nstdout: ${p2Res.stdout}\nstderr: ${p2Res.stderr}`);

    // Verify provider state while Process A is still paused:
    // Process B MUST NOT have mutated the provider! mutationCount must remain 0!
    const stateWhileBlocked = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(
      stateWhileBlocked.mutationCount,
      0,
      "CRITICAL: Process B must NOT issue a provider mutation while Process A's mutation is in flight"
    );

    // Expire lease again so Process C can attempt claim
    await pool!.query(
      `UPDATE plan_change_payment_operations SET "leaseExpiresAt" = NOW() - interval '1 second' WHERE id = $1`,
      [opId]
    );

    // 3. Spawn Process C while Process A is STILL blocked at the barrier
    // Process C retries/reclaims: sees that mutation was already dispatched,
    // pre-reads provider (still Basic), and MUST NOT call updateSubscription!
    const p3Res = await runChildWorker(
      [
        "--mode", "worker-reconcile-run",
        "--state-file", stateFile,
      ],
      {}
    );
    assert.equal(p3Res.code, 0, `Process C expected exit 0, got ${p3Res.code}\nstdout: ${p3Res.stdout}\nstderr: ${p3Res.stderr}`);

    // Verify provider state while Process A is STILL blocked:
    // Process C MUST NOT have mutated the provider! mutationCount must STILL be 0 across A, B, and C!
    const stateWhileCBlocked = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(
      stateWhileCBlocked.mutationCount,
      0,
      "CRITICAL: Process C must NOT issue a provider mutation while Process A's mutation is in flight"
    );
    assert.equal(
      stateWhileCBlocked.subscriptions[rzpSubId].planId,
      basicRzpId,
      "Provider subscription must still be on source plan across A, B, and C"
    );

    // 4. Release barrier for Process A
    await writeFile(barrierFile, JSON.stringify({ updateStarted: true, release: true }), "utf8");
    const p1Res = await p1Promise;
    assert.equal(p1Res.code, 0, `Process A expected exit 0 after barrier release\nstdout: ${p1Res.stdout}\nstderr: ${p1Res.stderr}`);

    // Process A's mutation has landed in the provider state
    const stateAfterA = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(stateAfterA.mutationCount, 1, "Process A completed mutation count must be exactly 1");
    assert.equal(
      stateAfterA.subscriptions[rzpSubId].planId,
      bizRzpId,
      "Provider subscription must now be on destination (Business) plan"
    );

    // 5. Run recovery worker (Process D) to reconcile destination state
    await pool!.query(
      `UPDATE plan_change_payment_operations SET "nextAttemptAt" = NULL, "leaseExpiresAt" = NULL WHERE id = $1`,
      [opId]
    );

    const p4Res = await runChildWorker(
      [
        "--mode", "worker-reconcile-run",
        "--state-file", stateFile,
      ],
      {}
    );
    assert.equal(p4Res.code, 0, `Process D expected exit 0\nstdout: ${p4Res.stdout}\nstderr: ${p4Res.stderr}`);

    // Final assertions:
    const finalState = JSON.parse(await readFile(stateFile, "utf8"));
    assert.equal(
      finalState.mutationCount,
      1,
      "CRITICAL: Provider mutation count must remain EXACTLY 1 — zero duplicate provider mutations across overlapping workers A, B, C, D"
    );

    const finalOp = await pool!.query<{ status: string }>(
      `SELECT status FROM plan_change_payment_operations WHERE id = $1`,
      [opId]
    );
    assert.equal(finalOp.rows[0]?.status, "COMPLETED", "Operation status must have converged to COMPLETED");

    // Local subscription and organization updated to Business plan!
    const finalSub = await pool!.query<{ planPriceId: string }>(
      `SELECT "planPriceId" FROM organization_subscriptions WHERE id = $1`,
      [subId]
    );
    assert.equal(finalSub.rows[0]?.planPriceId, bizPriceId, "Subscription planPriceId must be updated to destination Business plan");

    const finalOrg = await pool!.query<{ planId: string }>(
      `SELECT "planId" FROM organizations WHERE id = $1`,
      [orgId]
    );
    assert.equal(finalOrg.rows[0]?.planId, bizPlanId, "Organization planId must be updated to destination Business plan");
  } finally {
    await rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
});
