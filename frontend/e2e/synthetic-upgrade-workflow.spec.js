import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";

const fixturePath = process.env.PHASE14_FIXTURE_FILE;
const fixture = fixturePath ? JSON.parse(await (await import("node:fs/promises")).readFile(fixturePath, "utf8")) : {};
const pgRequire = createRequire(new URL("../../backend/package.json", import.meta.url));
const { Client } = pgRequire("pg");

for (const buyer of fixture.syntheticUpgradeBuyers ?? []) {
  const { viewport, sourcePlanCode, destinationPlanCode, interval } = buyer;
  test(`authenticated Buyer completes synthetic ${sourcePlanCode} ${interval} to ${destinationPlanCode} on ${viewport}`, async ({ browser }, testInfo) => {
    test.skip(!buyer || !process.env.BIDMI_UPGRADE_SYNTHETIC_EXECUTION_ENABLED,
      "Requires the guarded disposable synthetic upgrade browser fixture and execution gate");
    const context = await browser.newContext({ viewport: viewport === "mobile" ? { width: 390, height: 844 } : { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const providerRequests = [];
    page.on("request", (request) => { if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url()); });
    try {
      await page.goto(`/auth/buyer-login/${encodeURIComponent(buyer.slug)}`);
      await page.getByPlaceholder("Email Address").fill(buyer.account.email);
      await page.getByPlaceholder("Password").fill(buyer.account.password);
      await page.locator('form button[type="submit"]').click();
      await expect(page).toHaveURL(/\/buyer\/(?:home|billing)/);
      await page.goto("/buyer/billing");
      await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
      const panel = page.getByTestId("synthetic-upgrade-panel");
      await expect(panel).toBeVisible();
      await expect(panel.getByText(`${sourcePlanCode} ${interval === "MONTH" ? "Monthly" : "Annual"} upgrade`)).toBeVisible();
      const destination = page.getByRole("combobox", { name: "Destination plan" });
      if (destinationPlanCode === "ENTERPRISE" && sourcePlanCode === "BASIC") {
        await destination.click();
        await destination.press("ArrowDown");
        await destination.press("Enter");
      }
      await page.getByTestId("synthetic-upgrade-quote").click();
      await expect(panel.getByText(`${destinationPlanCode} · ${interval}`)).toBeVisible();
      await expect(panel.getByText("Verified synthetic source credit")).toBeVisible();
      await expect(panel.getByText("Prorated destination remainder")).toBeVisible();
      await expect(panel.getByText("Synthetic payable difference")).toBeVisible();
      await expect(panel.getByText("Future renewal")).toBeVisible();
      const execute = page.getByTestId("synthetic-upgrade-execute");
      await expect(execute).toBeDisabled();
      await page.getByTestId("synthetic-upgrade-consent").check();
      await execute.click();
      const status = page.getByTestId("synthetic-upgrade-status");
      await expect(status).toContainText("COMPLETED", { timeout: 30_000 });
      await expect(status).toContainText(`${destinationPlanCode} ${interval === "MONTH" ? "Monthly" : "Annual"} is active`);

      const token = await page.evaluate(() => {
        const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
        return JSON.parse(root.auth || "{}").accessToken;
      });
      const apiBase = process.env.BIDMI_E2E_BACKEND_URL;
      const operationResponse = await page.request.get(`${apiBase}/api/v1/billing/subscription/upgrade/synthetic/operations/latest`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      expect(operationResponse.status()).toBe(200);
      const operation = (await operationResponse.json()).data;
      expect(operation.status).toBe("COMPLETED");
      expect(operation.currentPlanCode).toBe(destinationPlanCode);
      expect(operation.currentInterval).toBe(interval);
      const billingResponse = await page.request.get(`${apiBase}/api/v1/billing/subscription`, { headers: { Authorization: `Bearer ${token}` } });
      expect(billingResponse.status()).toBe(200);
      const billing = (await billingResponse.json()).data;
      expect(billing.subscription.planCode).toBe(destinationPlanCode);
      expect(billing.subscription.paidAccessActive).toBe(true);

      const db = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
      try {
        await db.connect();
        const persisted = await db.query(`SELECT o.status,o."executionClass",o."subscriptionId",o."replacementSubscriptionId",o."paymentId",o."invoiceId",
          s."planPriceId",s."razorpaySubscriptionId",s."currentPeriodStart",s."currentPeriodEnd",s.version,p.code,pp.interval::text AS interval,
          (SELECT count(*)::int FROM billing_upgrade_synthetic_operations x WHERE x."organizationId"=o."organizationId" AND x.id=o.id AND x.status='COMPLETED') AS operations,
          (SELECT count(*)::int FROM billing_upgrade_synthetic_provider_steps x WHERE x."operationId"=o.id AND x.step='COLLECTION' AND x.status='CONFIRMED') AS collections,
          (SELECT count(*)::int FROM billing_upgrade_synthetic_credit_reservations x WHERE x."operationId"=o.id AND x.status='CONSUMED') AS credits,
          (SELECT count(*)::int FROM billing_upgrade_synthetic_payments x WHERE x."operationId"=o.id AND x.status='CAPTURED') AS payments,
          (SELECT count(*)::int FROM billing_upgrade_synthetic_invoice_ledger x WHERE x."operationId"=o.id AND x."syntheticOnly") AS invoices,
          (SELECT count(*)::int FROM subscription_history x WHERE x."subscriptionId"=o."subscriptionId" AND x."idempotencyKey"='synthetic-upgrade:'||o.id AND x.source='SYNTHETIC_UPGRADE') AS history
          FROM billing_upgrade_synthetic_operations o JOIN organization_subscriptions s ON s.id=o."subscriptionId" AND s."organizationId"=o."organizationId"
          JOIN plan_prices pp ON pp.id=s."planPriceId" JOIN plans p ON p.id=pp."planId" WHERE o.id=$1 AND o."organizationId"=$2`,
        [operation.operationId, buyer.organizationId]);
        expect(persisted.rowCount).toBe(1);
        expect(persisted.rows[0]).toMatchObject({ status: "COMPLETED", executionClass: "SYNTHETIC_ONLY", operations: 1, collections: 1, credits: 1, payments: 1, invoices: 1, history: 1, code: destinationPlanCode, interval });
        expect(persisted.rows[0].razorpaySubscriptionId).toBe(persisted.rows[0].replacementSubscriptionId);
        expect(persisted.rows[0].version).toBe(2);
        expect(operation.renewalAt).toBe(new Date(persisted.rows[0].currentPeriodEnd).toISOString());
      } finally { await db.end(); }
      expect(providerRequests).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`synthetic-upgrade-${viewport}.png`), fullPage: true });
    } finally { await context.close(); }
  });
}
