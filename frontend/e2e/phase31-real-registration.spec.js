import { expect, test } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

const captureFile = process.env.PHASE31_FAKE_EMAIL_CAPTURE;

async function capture(page, filename) {
  const directory = path.resolve(process.env.PLAYWRIGHT_OUTPUT_DIR || "test-results/trial-acceptance");
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: path.join(directory, filename), fullPage: true });
}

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
  await page.getByLabel("Company Portal ID").fill(organizationSlug);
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
  const welcomeDialog = page.getByRole("dialog");
  await expect(welcomeDialog).toBeVisible();
  await expect(welcomeDialog.getByText("Welcome to BID MI!", { exact: true })).toBeVisible();
  await expect(welcomeDialog.getByText("Your 30-day Basic free trial is now active.", { exact: true })).toBeVisible();
  await expect(welcomeDialog.getByText("Trial Start Date")).toBeVisible();
  await expect(welcomeDialog.getByText("Trial Expiry Date")).toBeVisible();
  await expect(welcomeDialog.getByText("2 employees", { exact: true })).toBeVisible();
  await expect(welcomeDialog.getByText("1 organization Super Admin", { exact: true })).toBeVisible();
  await expect(welcomeDialog.getByText("250 published Buyer RFQs per month", { exact: true })).toBeVisible();
  await expect(welcomeDialog.getByText("Unlimited vendors", { exact: true })).toBeVisible();
  await expect(welcomeDialog.getByText("Unlimited Iravya Procurement", { exact: true })).toBeVisible();
  await expect(welcomeDialog.getByRole("button", { name: "Get Started" })).toBeEnabled();
  await capture(page, "buyer-trial-welcome-desktop.png");
  await welcomeDialog.getByRole("button", { name: "Get Started" }).click();
  await expect(welcomeDialog).toBeHidden();
  await expect(page.getByRole("alert").filter({ hasText: "Free Trial Active" }).getByText(/\d+ days remaining/)).toBeVisible();
  await capture(page, "buyer-trial-dashboard-desktop.png");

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
  await expect(page.getByRole("alert").filter({ hasText: "Free Trial Active" }).getByText(/\d+ days remaining/)).toBeVisible();
  await expect(page.getByText("Current organization plan", { exact: true }).first()).toBeVisible();
  await capture(page, "buyer-trial-billing-desktop.png");
  await page.setViewportSize({ width: 375, height: 812 });
  const mobileWidth = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }));
  expect(mobileWidth.content).toBeLessThanOrEqual(mobileWidth.viewport);
  await capture(page, "buyer-trial-billing-mobile.png");
  await page.setViewportSize({ width: 1280, height: 800 });
  const subscriptionResponse = await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/subscription`, { headers: { Authorization: `Bearer ${token}` } });
  expect(subscriptionResponse.status()).toBe(200);
  const subscription = (await subscriptionResponse.json()).data;
  expect(subscription.subscription.status).toBe("TRIALING");
  expect(subscription.subscription.trialActive).toBe(true);
  expect(subscription.subscription.trialWelcomeAcknowledged).toBe(true);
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
  const upgradeInfoButton = page.getByRole("button", { name: "View Plans" });
  await expect(upgradeInfoButton).toHaveCount(1);
  await expect(upgradeInfoButton).toBeVisible();
  await expect(upgradeInfoButton).toBeEnabled();
  await expect(upgradeInfoButton).toHaveText("View Plans");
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

  const originalTrialStart = subscription.subscription.currentPeriodStart;
  const originalTrialEnd = subscription.subscription.trialEndsAt;
  await page.reload();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const refreshedSubscription = (await (await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/billing/subscription`, { headers: { Authorization: `Bearer ${token}` } })).json()).data;
  expect(refreshedSubscription.subscription.currentPeriodStart).toBe(originalTrialStart);
  expect(refreshedSubscription.subscription.trialEndsAt).toBe(originalTrialEnd);

  const duplicate = await page.request.post(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/auth/customer-registration`, {
    data: { name: "Duplicate Synthetic Buyer", email, password, organizationName: "Duplicate Organization", organizationSlug: `duplicate-${organizationSlug}` },
  });
  expect(duplicate.status()).toBe(200);
  expect((await duplicate.json()).data.message).toContain("verification email");
  await page.locator(".ant-dropdown-trigger").last().click();
  // The dropdown item contains a React Router link. Click the link itself so
  // this checks the real logout navigation instead of only dismissing the menu.
  await page.getByRole("link", { name: "Logout", exact: true }).click();
  await expect(page).toHaveURL(/\/auth\/buyer-login/);
  expect((await page.request.get(`${process.env.BIDMI_E2E_BACKEND_URL}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(401);
  await page.goto(`/auth/buyer-login/${encodeURIComponent(organizationSlug)}`);
  await page.getByPlaceholder("Email Address").fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.locator("form").first().locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/buyer\/home/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(/Free Trial Active/)).toBeVisible();
});
