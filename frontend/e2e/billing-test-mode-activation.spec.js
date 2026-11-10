import { expect, test } from "@playwright/test";

async function billingToken(page) {
  return page.evaluate(() => {
    const root = JSON.parse(globalThis.localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
}

async function status(page) {
  const response = await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/platform/billing/test-mode`, {
    headers: { Authorization: `Bearer ${await billingToken(page)}` },
  });
  expect(response.status()).toBe(200);
  return (await response.json()).data;
}

test("synthetic provider evidence cannot enable Test Mode checkout", async ({ browser }) => {
  const storageState = process.env.PLAYWRIGHT_BILLING_PLATFORM_STATE;
  test.skip(!storageState, "Requires the synthetic Platform Admin and disposable approved billing fixtures");
  const context = await browser.newContext({ storageState });
  const page = await context.newPage();
  const providerRequests = [];
  page.on("request", (request) => { if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url()); });

  await page.goto("/platform/billing");
  await page.getByRole("tab", { name: "Razorpay Test Mode" }).click();
  await expect(page.getByText("Not independently verified")).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify Provider Connection" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Enable Test Checkout" })).toBeDisabled();
  const before = await status(page);
  expect(before.environment).toBe("phase31-synthetic-checkout");
  expect(before.enabled).toBe(false);
  expect(before.enableAllowed).toBe(false);
  expect(before.provider.credentialsIndependentlyVerified).toBe(false);
  expect(before.mappings.map((mapping) => mapping.status)).toEqual(["VALID", "VALID", "VALID", "VALID", "VALID", "VALID"]);
  expect(before.blockers.some((blocker) => blocker.includes("Independent Razorpay"))).toBe(true);
  expect((await status(page)).enabled).toBe(false);
  expect(providerRequests).toEqual([]);
  await context.close();
});
