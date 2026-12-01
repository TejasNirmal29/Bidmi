import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const harnessUrl = process.env.RAZORPAY_MOCK_HARNESS_URL;
const resultPath = process.env.RAZORPAY_MOCK_BROWSER_RESULTS;
if (!harnessUrl || !/^http:\/\/127\.0\.0\.1:\d+\/__test__$/.test(harnessUrl)) {
  throw new Error("The isolated loopback Razorpay harness URL is required");
}

const scenarios = [
  { key: "basic-business", interval: "MONTH", label: "Basic Monthly to Business Monthly", targetPlanName: "Business", postUpgradeDowngradeLabel: /Downgrade to Basic/i },
  { key: "basic-enterprise", interval: "MONTH", label: "Basic Monthly to Enterprise Monthly", targetPlanName: "Enterprise", postUpgradeDowngradeLabel: /Downgrade to Basic/i },
  { key: "business-enterprise", interval: "MONTH", label: "Business Monthly to Enterprise Monthly", targetPlanName: "Enterprise", postUpgradeDowngradeLabel: /Downgrade to Business/i },
  { key: "basic-business-year", interval: "YEAR", label: "Basic Annual to Business Annual", targetPlanName: "Business", postUpgradeDowngradeLabel: /Downgrade to Basic/i },
  { key: "basic-enterprise-year", interval: "YEAR", label: "Basic Annual to Enterprise Annual", targetPlanName: "Enterprise", postUpgradeDowngradeLabel: /Downgrade to Basic/i },
  { key: "business-enterprise-year", interval: "YEAR", label: "Business Annual to Enterprise Annual", targetPlanName: "Enterprise", postUpgradeDowngradeLabel: /Downgrade to Business/i },
];

for (const scenario of scenarios) {
  for (const viewport of [
    { name: "desktop", width: 1280, height: 800 },
    { name: "mobile", width: 390, height: 844 },
  ]) {
    const scenarioKey = `${viewport.name}-${scenario.key}`;
    test(`authenticated Buyer completes ${scenario.label} on ${viewport.name}`, async ({ browser }, testInfo) => {
      const authDirectory = process.env.RAZORPAY_MOCK_AUTH_DIRECTORY ?? ".playwright-auth";
      const statePath = path.resolve(authDirectory, `buyer-admin-${scenarioKey}.json`);
      test.skip(!fs.existsSync(statePath), `Requires isolated authenticated ${scenarioKey} Buyer state`);
    const context = await browser.newContext({
      storageState: statePath,
      viewport: { width: viewport.width, height: viewport.height },
    });
    const page = await context.newPage();
    const apiResponses = [];
    page.on("response", (response) => {
      if (new URL(response.url()).pathname.startsWith("/api/v1/billing/subscription/upgrade")) {
        const entry = { path: new URL(response.url()).pathname, status: response.status() };
        apiResponses.push(entry);
        void response.json().then((body) => { entry.body = body; }).catch(() => undefined);
      }
    });
    await page.addInitScript(({ localHarnessUrl }) => {
      globalThis.__BIDMI_RZP_MOCK_CHECKOUT_HARNESS__ = async ({ type, operation, checkout }) => {
        const endpoint = type === "authorization" ? "checkout/authorization" : "checkout/differential";
        const body = type === "authorization"
          ? { subscriptionId: operation.replacementSubscriptionId }
          : { orderId: checkout.order_id, amount: checkout.amount };
        const response = await fetch(`${localHarnessUrl}/${endpoint}`, {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
        });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || `Local Checkout harness failed (${response.status})`);
        globalThis.__BIDMI_RZP_MOCK_LAST_CALLBACK__ = payload;
        return payload;
      };
    }, { localHarnessUrl: harnessUrl });

    const openUpgradeModal = async () => {
      await page.goto(`/buyer/billing?interval=${scenario.interval}`);
      await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
      const upgrade = page.getByRole("button", { name: new RegExp(`Upgrade to ${scenario.targetPlanName}`, "i") });
      await expect(upgrade.first()).toBeVisible({ timeout: 25_000 });
      await upgrade.first().click();
      try { await expect(page.getByTestId("razorpay-mock-upgrade-card")).toBeVisible({ timeout: 12_000 }); }
      catch { throw new Error(`Mock upgrade card did not mount; upgrade API responses=${JSON.stringify(apiResponses)}`); }
    };

    try {
      await openUpgradeModal();
      await page.getByTestId("rzp-mock-get-quote-btn").click();
      await expect(page.getByTestId("rzp-mock-consent-checkbox")).toBeVisible();
      await page.getByTestId("rzp-mock-consent-checkbox").check();
      await page.getByTestId("rzp-mock-execute-btn").click();
      if (scenario.interval === "YEAR") {
        await expect(page.getByTestId("rzp-mock-annual-notice")).toBeVisible({ timeout: 30_000 });
        await expect(page.getByTestId("rzp-mock-authorize-btn")).toHaveCount(0);
        await expect(page.getByTestId("rzp-mock-pay-btn")).toBeVisible({ timeout: 30_000 });
      } else {
        await expect(page.getByTestId("rzp-mock-authorize-btn")).toBeVisible({ timeout: 30_000 });

        // Refresh recovery before mandate authorization: the durable operation ID
        // comes from Buyer session state and every rendered operation is read from the backend.
        await openUpgradeModal();
        await expect(page.getByTestId("rzp-mock-authorize-btn")).toBeVisible();
        await page.getByTestId("rzp-mock-authorize-btn").click();
        await expect(page.getByTestId("rzp-mock-pay-btn")).toBeVisible({ timeout: 30_000 });
        await expect.poll(() => apiResponses.some((item) => item.path.includes("/authorization/complete") && item.status === 200)).toBeTruthy();
      }

      // Refresh recovery after authorization and before differential Checkout.
      await openUpgradeModal();
      await expect(page.getByTestId("rzp-mock-pay-btn")).toBeVisible();
      await page.getByTestId("rzp-mock-pay-btn").click();
      await expect(page.getByTestId("rzp-mock-error")).toContainText(/Payment verification failed/i);
      await expect.poll(() => apiResponses.some((item) => item.path.includes("/checkout/complete") && item.status === 409)).toBeTruthy();

      // Replaying the same Checkout callback must not create a second capture.
      await page.getByTestId("rzp-mock-pay-btn").click();
      await expect.poll(() => apiResponses.filter((item) => item.path.includes("/checkout/complete") && item.status === 409).length).toBeGreaterThanOrEqual(2);

      const callback = await page.evaluate(() => globalThis.__BIDMI_RZP_MOCK_LAST_CALLBACK__);
      expect(callback?.razorpay_payment_id).toMatch(/^pay_local/);
      const webhook = await page.request.post(`${harnessUrl}/deliver-capture-webhook`, { data: { paymentId: callback.razorpay_payment_id } });
      expect(webhook.status()).toBe(202);

      // The webhook worker completes the durable operation; the mounted Buyer
      // view polls its status and closes the modal when completion is observed.
      await expect.poll(async () => {
        return await page.getByRole("button", { name: scenario.postUpgradeDowngradeLabel }).count() === 1;
      }, { timeout: 60_000, intervals: [1_000, 2_000, 3_000] }).toBeTruthy();

      const accepted = (item, endpoint) => item.path.includes(`/razorpay/mock${endpoint}`) && item.status >= 200 && item.status < 300;
      expect(apiResponses.some((item) => accepted(item, "/quote")), JSON.stringify(apiResponses)).toBeTruthy();
      expect(apiResponses.some((item) => accepted(item, "/consent")), JSON.stringify(apiResponses)).toBeTruthy();
      expect(apiResponses.some((item) => accepted(item, "/execute")), JSON.stringify(apiResponses)).toBeTruthy();
      if (scenario.interval === "MONTH") {
        expect(apiResponses.some((item) => item.path.includes("/authorization/complete") && item.status >= 200 && item.status < 300), JSON.stringify(apiResponses)).toBeTruthy();
      }
      expect(apiResponses.filter((item) => item.path.includes("/checkout/complete") && item.status === 409).length).toBeGreaterThanOrEqual(2);
      expect(apiResponses.every((item) => item.status < 500)).toBeTruthy();
      const operationId = await page.evaluate(() => {
        for (let index = 0; index < sessionStorage.length; index += 1) {
          const key = sessionStorage.key(index);
          if (key?.startsWith("bidmi_rzp_mock_upgrade_op_")) return sessionStorage.getItem(key);
        }
        return null;
      });
      expect(operationId).toMatch(/^[0-9a-f-]{36}$/i);
      await page.reload();
      await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
      await expect(page.getByRole("button", { name: scenario.postUpgradeDowngradeLabel })).toHaveCount(1);
      await expect(page.getByText("Active subscription").first()).toBeVisible();
      const screenshotPath = testInfo.outputPath(`razorpay-upgrade-${scenarioKey}.png`);
      await page.screenshot({ path: screenshotPath, fullPage: true, animations: "disabled" });
      if (resultPath) fs.appendFileSync(resultPath, `${JSON.stringify({ scenarioKey, viewport: viewport.name, operationId, screenshotPath })}\n`, { mode: 0o600 });
    } finally {
      await context.close();
    }
  });
  }
}
