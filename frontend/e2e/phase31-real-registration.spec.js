import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";

const captureFile = process.env.PHASE31_FAKE_EMAIL_CAPTURE;

async function capturedVerificationEmail(email) {
  if (!captureFile) throw new Error("The disposable fake email worker is not configured");
  let content = "";
  try { content = await readFile(captureFile, "utf8"); } catch {}
  return content.split(/\r?\n/).filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).find((message) => message?.to === email && message?.template === "REGISTRATION_VERIFICATION");
}

test("disposable registration delivers verification through the outbox, creates the tenant and logs in", async ({ page }) => {
  const email = `phase31-registration-${Date.now()}@example.invalid`;
  const organizationSlug = `phase31-registration-${Date.now().toString(36)}`;
  const password = "Phase31StrongPass9!";

  await page.goto("/auth/buyer-register");
  await page.getByLabel("Your name").fill("Phase 31 Synthetic Buyer");
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Organization name").fill("Phase 31 Synthetic Organization");
  await page.getByLabel("Organization URL name").fill(organizationSlug);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill(password);
  await page.getByRole("button", { name: "Send verification email" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();

  let delivered;
  await expect.poll(async () => {
    delivered = await capturedVerificationEmail(email);
    return Boolean(delivered);
  }, { timeout: 15_000 }).toBe(true);
  expect(delivered.payload.name).toBe("Phase 31 Synthetic Buyer");
  expect(delivered.payload.verificationUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/auth\/verify-email#token=[a-f0-9]{64}$/i);

  await page.goto(delivered.payload.verificationUrl);
  await expect(page.getByText("Your BASIC trial is active", { exact: true })).toBeVisible();
  await expect(page.getByText(/30-day trial started after email verification/i)).toBeVisible();
  await page.getByRole("link", { name: "Sign in and open your dashboard" }).click();
  await page.getByPlaceholder("Email Address").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.locator("form").first().locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/buyer\/home/);
  await expect(page.getByText(/Your BASIC trial is active — 30 days remaining/)).toBeVisible();

  const token = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
  expect(token).toBeTruthy();
  const me = await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  expect(me.status()).toBe(200);
  const profile = (await me.json()).data;
  expect(profile.organizationSlug).toBe(organizationSlug);
  expect(profile.billingEnforced).toBe(true);
  expect(profile.hasBillingAccess).toBe(true);

  const plansResponse = await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/plans`, { headers: { Authorization: `Bearer ${token}` } });
  expect(plansResponse.status()).toBe(200);
  const plansData = (await plansResponse.json()).data;
  const plans = plansData.plans;
  const trialPlan = plans.find((plan) => plan.trialAvailable === true);
  expect(trialPlan, "the disposable fixture may exercise the trial policy through the API").toBeTruthy();

  const trialRequests = [];
  const providerRequests = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/v1/billing/trial")) trialRequests.push(request);
    if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url());
  });
  expect(providerRequests).toEqual([]);
  expect(trialRequests).toHaveLength(0);
  await page.getByRole("button", { name: "View plans and billing" }).click();
  await expect(page).toHaveURL(/\/buyer\/billing/);
  await expect(page.getByText(/Your BASIC trial is active — 30 days remaining/)).toBeVisible();
  await expect(page.getByText("Current organization plan", { exact: true })).toBeVisible();
  const subscriptionResponse = await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/subscription`, { headers: { Authorization: `Bearer ${token}` } });
  expect(subscriptionResponse.status()).toBe(200);
  const subscription = (await subscriptionResponse.json()).data;
  expect(subscription.subscription.status).toBe("TRIALING");
  expect(subscription.subscription.trialActive).toBe(true);
  expect(subscription.subscription.trialDaysRemaining).toBe(30);
  expect(subscription.subscription.paidAccessActive).toBe(false);
  expect(subscription.subscription.planCode).toBe("BASIC");
  expect(subscription.subscription.trialEndsAt).toBeTruthy();
  expect(new Date(subscription.subscription.trialEndsAt).getTime() - new Date(subscription.subscription.currentPeriodStart).getTime()).toBe(30 * 24 * 60 * 60 * 1000);
  expect(subscription.organizationPlan.code).toBe("BASIC");
  const accessAfterTrial = await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  expect((await accessAfterTrial.json()).data.hasBillingAccess).toBe(true);
  expect(trialPlan.planCode ?? trialPlan.code).toBe("BASIC");
  expect(plansData.checkoutAvailable).toBe(false);
  const upgradeInfoButton = page.getByRole("button", { name: /Upgrade to Full Plan/ });
  await expect(upgradeInfoButton).toHaveCount(1);
  await expect(upgradeInfoButton).toBeVisible();
  await expect(upgradeInfoButton).toBeEnabled();
  await expect(upgradeInfoButton).toHaveText("Upgrade to Full Plan");
  const planSection = page.getByText("2. Available plans and pricing", { exact: true });
  const actionPosts = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "POST" && url.pathname.startsWith("/api/v1/billing/")) actionPosts.push(url.pathname);
  });
  await upgradeInfoButton.click();
  await expect(planSection).toBeInViewport();
  expect(actionPosts, "the informational scroll action must not call a billing mutation").toEqual([]);
  expect(providerRequests).toEqual([]);
  expect(trialRequests).toHaveLength(0);

  const duplicate = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/auth/customer-registration`, {
    data: { name: "Duplicate Synthetic Buyer", email, password, organizationName: "Duplicate Organization", organizationSlug: `duplicate-${organizationSlug}` },
  });
  expect(duplicate.status()).toBe(200);
  expect((await duplicate.json()).data.message).toContain("verification email");
  await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/auth/logout`, { headers: { Authorization: `Bearer ${token}` } });
  expect((await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(401);
});
