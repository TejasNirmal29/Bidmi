import { expect, test } from "@playwright/test";

for (const viewport of [
  { name: "desktop", width: 1440, height: 1000 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test(`upgrade review demonstration is non-chargeable on ${viewport.name}`, async ({ browser }, testInfo) => {
    const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
    const billingOrProviderRequests = [];
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("request", (request) => {
      const url = request.url();
      if (/\/api\/|razorpay/i.test(url)) billingOrProviderRequests.push(`${request.method()} ${url}`);
    });

    try {
      await page.goto("/e2e/upgrade-review-demo-harness.html");
      await expect(page.getByTestId("automatic-upgrade-disabled"), pageErrors.join("\n")).toBeVisible();
      await expect(page.getByText("Self-service upgrades are not available yet", { exact: true })).toBeVisible();
      await expect(page.getByText("Provider proration and billing-period behavior have not been verified", { exact: true })).toBeVisible();
      await expect(page.getByText("Automatic upgrade execution remains disabled", { exact: true })).toBeVisible();
      await expect(page.getByText("DEMONSTRATION ONLY", { exact: true })).toBeVisible();
      await expect(page.getByText("Synthetic example — not a quote", { exact: true })).toBeVisible();
      await expect(page.getByText("Not calculated. Finance/Tax policy is pending.", { exact: true })).toBeVisible();
      await expect(page.getByText("Not determined. Provider period/anniversary behavior is unverified.", { exact: true })).toBeVisible();
      await expect(page.getByText("Basic · Monthly", { exact: true })).toBeVisible();
      await expect(page.getByText("Business · Monthly", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: /pay|checkout|authorize/i })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /review authorization/i })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Record demonstration acknowledgment" })).toBeDisabled();
      expect(await page.evaluate(() => Boolean(window.__upgradeAcceptAttempted))).toBe(false);
      expect(await page.evaluate(() => Boolean(window.__upgradeStatusRefreshAttempted))).toBe(false);
      await page.screenshot({ path: testInfo.outputPath(`upgrade-review-demo-${viewport.name}.png`), fullPage: true });
      expect(billingOrProviderRequests).toEqual([]);
    } finally {
      await page.close();
    }
  });

  test(`authenticated review component shows demonstration quote without payment on ${viewport.name}`, async ({ browser }, testInfo) => {
    const page = await browser.newPage({ viewport: { width: viewport.width, height: viewport.height } });
    const providerWrites = [];
    page.on("request", (request) => {
      if (/razorpay|\/api\//i.test(request.url()) || request.method() !== "GET") providerWrites.push(`${request.method()} ${request.url()}`);
    });
    try {
      await page.goto("/e2e/upgrade-consent-demo-harness.html");
      const review = page.getByTestId("automatic-upgrade-demo-review");
      await expect(review).toBeVisible();
      await expect(review.getByText("Demonstration only — no payment or plan change")).toBeVisible();
      await expect(review.getByText(/not verified paid credit/)).toBeVisible();
      await expect(review.getByText("Unavailable — Finance/Tax approval required")).toBeVisible();
      await expect(review.getByRole("button", { name: /pay|checkout|authorize/i })).toHaveCount(0);
      await review.getByRole("checkbox").check();
      await review.getByRole("button", { name: "Record demonstration acknowledgment" }).click();
      expect(await page.evaluate(() => Boolean(window.__demoConsentAttempted))).toBe(true);
      expect(providerWrites).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`upgrade-demo-consent-${viewport.name}.png`), fullPage: true });
    } finally {
      await page.close();
    }
  });
}
