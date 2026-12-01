import { expect, test } from "@playwright/test";
import { createHmac, randomInt } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const backendBase = process.env.BIDMI_E2E_BACKEND_URL?.replace(/\/$/, "");
if (!backendBase) throw new Error("BIDMI_E2E_BACKEND_URL is required for isolated authenticated API assertions");
const apiBase = process.env.PHASE14_API_BASE ?? `${backendBase}/api/v1`;
const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));

async function login(page, portal, account, orgSlug) {
  await page.goto(`/auth/${portal}-login/${orgSlug}`);
  const form = page.locator("form").first();
  await form.getByPlaceholder(portal === "vendor" ? "Vendor Email Address" : "Email Address").fill(account.email);
  await form.getByPlaceholder("Password").fill(account.password);
  await form.locator('button[type="submit"]').click();
}

async function token(page) {
  return page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
}

async function restorePlatformState(page, statePath) {
  if (!statePath) return false;
  const state = JSON.parse(await readFile(statePath, "utf8"));
  if (state.cookies?.length) await page.context().addCookies(state.cookies);
  await page.addInitScript(({ origins }) => {
    for (const entry of origins) {
      if (location.origin !== entry.origin) continue;
      for (const item of entry.localStorage ?? []) localStorage.setItem(item.name, item.value);
    }
  }, { origins: state.origins ?? [] });
  await page.goto("/platform/home");
  await expect(page).toHaveURL(/\/platform\/home$/);
  expect(await token(page)).toBeTruthy();
  return true;
}

function totpAt(secret, timestamp = Date.now()) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bytes = [];
  let buffer = 0;
  let bitCount = 0;
  for (const char of secret.toUpperCase().replace(/=+$/, "")) {
    const value = alphabet.indexOf(char);
    if (value < 0) throw new Error("Synthetic MFA secret is not valid base32");
    buffer = (buffer << 5) | value;
    bitCount += 5;
    if (bitCount >= 8) {
      bitCount -= 8;
      bytes.push((buffer >> bitCount) & 0xff);
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(timestamp / 30_000)));
  const digest = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function freshTotp(secret) {
  const remainingMs = 30_000 - (Date.now() % 30_000);
  if (remainingMs < 8_000) await new Promise((resolve) => setTimeout(resolve, remainingMs + 250));
  return totpAt(secret);
}

function invalidTotp(secret) {
  const currentStep = Math.floor(Date.now() / 30_000);
  const acceptedWindow = new Set([-2, -1, 0, 1, 2].map((offset) => totpAt(secret, (currentStep + offset) * 30_000)));
  let candidate;
  do { candidate = String(randomInt(0, 1_000_000)).padStart(6, "0"); } while (acceptedWindow.has(candidate));
  return candidate;
}

async function submitMfaCode(page, code, buttonName = "Verify and continue") {
  const responsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/auth/mfa/verify") && response.request().method() === "POST");
  await page.getByPlaceholder("000000").fill(code);
  await page.getByRole("button", { name: buttonName }).click();
  return responsePromise;
}

async function platformLogin(page, platformAdmin = fixtures.platformAdminPhase15 ?? fixtures.platformAdmin) {
  await page.goto("/auth/platform");
  const form = page.locator("form").first();
  await form.getByPlaceholder("Email Address").fill(platformAdmin.email);
  await form.getByPlaceholder("Password").fill(platformAdmin.password);
  const loginResponsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/auth/platform/login") && response.request().method() === "POST");
  await form.locator('button[type="submit"]').click();
  const loginResponse = await loginResponsePromise;
  const loginPayload = await loginResponse.json().catch(() => ({}));
  if (!loginResponse.ok()) {
    throw new Error(`Synthetic Platform Admin login failed with HTTP ${loginResponse.status()}: ${loginPayload.message ?? "authentication rejected"}`);
  }
  if (!loginPayload.data?.mfaRequired && !loginPayload.data?.mfaSetupRequired) {
    throw new Error("Platform Admin login returned no MFA challenge; refusing to treat the page route alone as authenticated.");
  }
  await expect(page).toHaveURL(/\/auth\/platform-mfa$/, { timeout: 30_000 });

  if (!platformAdmin.mfaSecret) {
    const setupResponsePromise = page.waitForResponse((response) => response.url().endsWith("/auth/mfa/setup/init") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Set up authenticator app" }).click();
    const setupResponse = await setupResponsePromise;
    expect(setupResponse.ok()).toBeTruthy();
    platformAdmin.mfaSecret = (await setupResponse.json()).data.manualSecret;
    expect(platformAdmin.mfaSecret).toBeTruthy();
    await writeFile(fixturePath, JSON.stringify(fixtures, null, 2), { mode: 0o600 });
    await expect(page.getByText(platformAdmin.mfaSecret, { exact: true })).toBeVisible();
    const verifyPromise = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/auth/mfa/setup/confirm") && response.request().method() === "POST");
    await page.getByPlaceholder("000000").fill(await freshTotp(platformAdmin.mfaSecret));
    await page.getByRole("button", { name: "Verify and enable MFA" }).click();
    const verifyResponse = await verifyPromise;
    expect(verifyResponse.ok()).toBeTruthy();
    await page.getByRole("button", { name: "I saved these codes" }).click();
  } else {
    let verified = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await submitMfaCode(page, await freshTotp(platformAdmin.mfaSecret));
      if (response.ok()) { verified = true; break; }
      const payload = await response.json().catch(() => ({}));
      if (attempt === 0 && response.status() === 401 && /invalid verification code/i.test(payload.message ?? "")) continue;
      throw new Error(`Synthetic Platform Admin MFA failed with HTTP ${response.status()}: ${payload.message ?? "verification rejected"}`);
    }
    expect(verified, "Platform Admin MFA verification should complete").toBeTruthy();
  }
  await expect(page).toHaveURL(/\/platform\/home$/, { timeout: 30_000 });
}

test("real Buyer login reaches billing, plans and history with checkout blocked", async ({ page }) => {
  const providerRequests = [];
  page.on("request", (request) => { if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url()); });
  await login(page, "buyer", fixtures.buyer, fixtures.organization.slug);
  await expect(page).toHaveURL(/\/buyer\/home/);
  await page.goto("/buyer/billing");
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
  await expect(page.getByText("Current organization plan", { exact: true })).toHaveCount(2);
  await expect(page.getByText("Subscription history", { exact: true })).toBeVisible();
  // Unsupported checkout actions are hidden; disabled placeholder buttons are
  // not presented as if a purchase action exists.
  await expect(page.getByRole("button", { name: "Continue to checkout" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Not available for checkout" })).toHaveCount(0);

  const accessToken = await token(page);
  expect(accessToken).toBeTruthy();
  const plans = await page.request.get(`${apiBase}/billing/plans`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(plans.status()).toBe(200);
  const subscription = await page.request.get(`${apiBase}/billing/subscription?limit=10&offset=0`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(subscription.status()).toBe(200);
  const billing = (await subscription.json()).data;
  expect(billing.organizationPlan.code).toBe("BUSINESS");
  expect(billing.subscription).toBeNull();
  const foreignOperation = await page.request.get(`${apiBase}/billing/checkout/${fixtures.foreignCheckoutOperationId}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(foreignOperation.status()).toBe(404);

  const procurementBefore = await page.request.get(`${apiBase}/bid/iravya-procurement/subscription`, { headers: { Authorization: `Bearer ${accessToken}` } });
  const procurementAgain = await page.request.get(`${apiBase}/bid/iravya-procurement/subscription`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(procurementBefore.status()).toBe(200);
  expect(procurementAgain.status()).toBe(200);
  expect((await procurementAgain.json()).data).toEqual((await procurementBefore.json()).data);
  expect(providerRequests).toEqual([]);

  for (const width of [375, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
    const overflows = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflows, `unexpected horizontal overflow at ${width}px`).toBeFalsy();
  }

  await page.goto("/auth/logout");
  await expect(page).toHaveURL(/\/auth\/buyer-login/);
  const clearedToken = await token(page);
  expect(clearedToken).toBeFalsy();
  const expiredSession = await page.request.get(`${apiBase}/auth/me`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(expiredSession.status()).toBe(401);
});

test("organization settings render company and billing fields from the API for an organization admin", async ({ page }) => {
  const profile = {
    companyName: "Synthetic Browser Organization",
    companyType: "Private Limited",
    companyWebsite: "https://example.test",
    companyAddress: "12 Test Street",
    companyCity: "Pune",
    companyState: "Maharashtra",
    companyPincode: "411001",
    companyPhone: "+910000000000",
    companyGstNumber: "TEST-GSTIN",
    companyContactName: "Synthetic Contact",
    billingEmail: "accounts@example.test",
  };
  await page.route("**/api/v1/bid/options/po-branding", (route) => route.fulfill({
    status: 200,
    json: { success: true, data: profile },
  }));
  await login(page, "buyer", fixtures.buyer, fixtures.organization.slug);
  await expect(page).toHaveURL(/\/buyer\/home/);
  await page.goto("/buyer/settings?tab=organization");
  await expect(page.getByText("Organization profile", { exact: true })).toBeVisible();
  const profileField = page.getByRole("textbox", { name: "Legal/business name" });
  await expect(profileField).toBeVisible();
  await expect(profileField).toBeEnabled();
  await expect(page.getByRole("button", { name: "Save organization" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Manage team members" })).toHaveAttribute("href", "/buyer/team");
  await expect(page.getByRole("link", { name: "Subscription & billing" })).toHaveAttribute("href", "/buyer/billing");
  await expect(profileField).toHaveValue(profile.companyName);
  await expect(page.getByRole("combobox", { name: "Organization type" })).toBeVisible();
  await expect(page.locator(".ant-select-selection-item", { hasText: profile.companyType })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Billing email" })).toHaveValue(profile.billingEmail);
  await expect(page.getByRole("textbox", { name: "GSTIN" })).toHaveValue(profile.companyGstNumber);
});

test("real Vendor login reaches vendor dashboard and is denied Platform billing", async ({ page }) => {
  await login(page, "vendor", fixtures.vendor, fixtures.organization.slug);
  await expect(page).toHaveURL(/\/vendor\/home/);
  const accessToken = await token(page);
  const platformBilling = await page.request.get(`${apiBase}/platform/billing/summary`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect([401, 403]).toContain(platformBilling.status());
  const platformPrices = await page.request.get(`${apiBase}/platform/billing/prices`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect([401, 403]).toContain(platformPrices.status());
});

test("real Buyer staff login cannot read organization or Platform billing", async ({ page }) => {
  await login(page, "buyer", fixtures.buyerStaff, fixtures.organization.slug);
  await expect(page).toHaveURL(/\/buyer\/home/);
  const accessToken = await token(page);
  expect(accessToken).toBeTruthy();
  const headers = { Authorization: `Bearer ${accessToken}` };
  const buyerBilling = await page.request.get(`${apiBase}/billing/subscription`, { headers });
  expect(buyerBilling.status()).toBe(403);
  const platformPricing = await page.request.get(`${apiBase}/platform/billing/prices`, { headers });
  expect(platformPricing.status()).toBe(403);
});

test("real Iravya Vendor login has no assignment or quotation workflow", async ({ page }) => {
  await login(page, "vendor", fixtures.iravyaVendor, fixtures.iravyaVendorOrganization?.slug ?? fixtures.organization.slug);
  await expect(page).toHaveURL(/\/vendor\/home/);
  await expect(page.getByRole("textbox", { name: "Search modules" })).toBeVisible();
  await expect(page.getByText("Company Profile", { exact: true })).toBeVisible();
  await expect(page.getByText("Assigned Procurement Items", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Iravya Sourcing", { exact: true })).toHaveCount(0);
  const accessToken = await token(page);
  const coreSubscription = await page.request.get(`${apiBase}/billing/subscription`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect([401, 403]).toContain(coreSubscription.status());
});

test("real Platform Admin enrolls MFA and can inspect Core billing", async ({ page }) => {
  await platformLogin(page);
  if (process.env.PHASE31_PLATFORM_ADMIN_STATE) {
    await page.context().storageState({ path: process.env.PHASE31_PLATFORM_ADMIN_STATE });
  }
  await page.goto("/platform/billing");
  await expect(page.getByRole("heading", { name: "Core billing operations" })).toBeVisible();
  await expect(page.getByText("Commercial and integration readiness")).toBeVisible();
  const accessToken = await token(page);
  const summary = await page.request.get(`${apiBase}/platform/billing/summary`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(summary.status()).toBe(200);

  const foreign = await page.request.get(`${apiBase}/billing/checkout/${fixtures.foreignCheckoutOperationId}`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(foreign.status()).toBe(403);
});

test("Platform Admin rejects an invalid MFA code and receives an authorized session only after valid MFA", async ({ page }) => {
  const platformAdmin = fixtures.platformAdminPhase15 ?? fixtures.platformAdmin;
  expect(platformAdmin.mfaSecret, "the prior guarded MFA enrollment must be persisted in the fixture").toBeTruthy();
  await page.goto("/auth/platform");
  const form = page.locator("form").first();
  await form.getByPlaceholder("Email Address").fill(platformAdmin.email);
  await form.getByPlaceholder("Password").fill(platformAdmin.password);
  const loginResponsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/auth/platform/login") && response.request().method() === "POST");
  await form.locator('button[type="submit"]').click();
  const loginResponse = await loginResponsePromise;
  expect(loginResponse.status()).toBe(200);
  const loginPayload = await loginResponse.json();
  expect(loginPayload.data.mfaRequired || loginPayload.data.mfaSetupRequired).toBeTruthy();
  await expect(page).toHaveURL(/\/auth\/platform-mfa$/, { timeout: 30_000 });

  const invalidResponse = await submitMfaCode(page, invalidTotp(platformAdmin.mfaSecret));
  expect(invalidResponse.status()).toBe(401);
  const invalidPayload = await invalidResponse.json();
  expect(invalidPayload.message).toMatch(/invalid verification code/i);
  expect(await token(page)).toBeFalsy();
  await expect(page).toHaveURL(/\/auth\/platform-mfa$/);

  let verified = false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await submitMfaCode(page, await freshTotp(platformAdmin.mfaSecret));
    if (response.ok()) { verified = true; break; }
    const payload = await response.json().catch(() => ({}));
    if (attempt === 0 && response.status() === 401 && /invalid verification code/i.test(payload.message ?? "")) continue;
    throw new Error(`Synthetic Platform Admin MFA failed with HTTP ${response.status()}: ${payload.message ?? "verification rejected"}`);
  }
  expect(verified).toBeTruthy();
  await expect(page).toHaveURL(/\/platform\/home$/, { timeout: 30_000 });
  const accessToken = await token(page);
  expect(accessToken).toBeTruthy();
  const me = await page.request.get(`${apiBase}/auth/me`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect(me.status()).toBe(200);
  expect((await me.json()).data.role).toBe("PLATFORM_SUPER_ADMIN");
});

test("Platform Admin reads current Test Mode preflight while checkout stays disabled", async ({ page }) => {
  if (!await restorePlatformState(page, process.env.PHASE31_PLATFORM_ADMIN_STATE)) await platformLogin(page);
  const accessToken = await token(page);
  const response = await page.request.get(`${apiBase}/platform/billing/test-mode`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  expect(response.status()).toBe(200);
  const preflight = (await response.json()).data;
  expect(preflight.enableAllowed).toBe(false);
  expect(preflight.enabled).toBe(false);
  expect(preflight.blockers.length).toBeGreaterThan(0);
  console.log(`AUTHENTICATED_TEST_MODE_PREFLIGHT ${JSON.stringify({ blockerCount: preflight.blockers.length, blockers: preflight.blockers })}`);
});

test("Platform Admin can save, revise and submit an unapproved draft price", async ({ page }) => {
  if (!await restorePlatformState(page, process.env.PHASE31_PLATFORM_ADMIN_STATE)) await platformLogin(page);
  await page.goto("/platform/billing");
  await page.getByRole("tab", { name: "Plan pricing" }).click();
  await expect(page.getByText("Approval and provider verification are separate")).toBeVisible();
  const basicMonthly = page.locator(".ant-table-row").filter({ hasText: "Basic · Monthly" });
  await expect(basicMonthly).toBeVisible();
  await expect(basicMonthly.getByText("DRAFT", { exact: true })).toBeVisible();
  // An approved price may remain linked while this separate draft is unapproved.
  await expect(basicMonthly.getByText("Draft is not approved or chargeable", { exact: true })).toBeVisible();

  const businessMonthly = page.locator(".ant-table-row").filter({ hasText: "Business · Monthly" });
  const pendingApproval = businessMonthly.getByText("PENDING APPROVAL", { exact: true });
  if (await pendingApproval.count()) {
    await expect(pendingApproval).toBeVisible();
    await expect(businessMonthly.getByRole("button", { name: "Create revised draft" })).toBeDisabled();
    return;
  }
  await businessMonthly.getByRole("button", { name: /Save as draft|Create revised draft/ }).click();
  await page.getByRole("spinbutton", { name: "Draft amount in rupees" }).fill("6001");
  await page.getByRole("button", { name: "Save new draft version" }).click();
  await expect(businessMonthly.getByText("DRAFT", { exact: true })).toBeVisible();
  await expect(businessMonthly.getByText("Draft is not approved or chargeable", { exact: true })).toBeVisible();

  await businessMonthly.getByRole("button", { name: "Create revised draft" }).click();
  await page.getByRole("spinbutton", { name: "Draft amount in rupees" }).fill("6002");
  await page.getByRole("button", { name: "Save new draft version" }).click();
  await businessMonthly.getByRole("button", { name: "Submit for approval" }).click();
  await page.getByRole("textbox", { name: "Approval submission reason" }).fill("Review the proposed Business monthly amount.");
  await page.getByRole("button", { name: "Submit for approval" }).last().click();
  await expect(businessMonthly.getByText("PENDING APPROVAL", { exact: true })).toBeVisible();
});

test("a different synthetic Platform Admin can open review for the submitted draft without approving it", async ({ page }) => {
  const submitter = fixtures.platformAdminPhase15 ?? fixtures.platformAdmin;
  const reviewer = fixtures.platformAdmin;
  expect(reviewer.email).not.toBe(submitter.email);
  await platformLogin(page, reviewer);
  await page.goto("/platform/billing");
  await page.getByRole("tab", { name: "Plan pricing" }).click();
  await expect(page.getByText("Approval and provider verification are separate")).toBeVisible();
  const businessMonthly = page.locator(".ant-table-row").filter({ hasText: "Business · Monthly" });
  await expect(businessMonthly.getByText("PENDING APPROVAL", { exact: true })).toBeVisible();
  await businessMonthly.getByRole("button", { name: "Review price" }).click();
  await expect(page.getByRole("dialog", { name: "Review Business month" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve price" })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("production bundle preserves authenticated Buyer session and authorized API access", async ({ page }) => {
  test.skip(process.env.PLAYWRIGHT_EXPECT_PRODUCTION !== "1", "Runs only against the isolated production frontend bundle");
  const pageErrors = [];
  const providerRequests = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("request", (request) => { if (/razorpay\.com/i.test(request.url())) providerRequests.push(request.url()); });

  await login(page, "buyer", fixtures.buyer, fixtures.organization.slug);
  await expect(page).toHaveURL(/\/buyer\/home/);
  await page.goto("/buyer/settings?tab=organization");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await page.getByRole("link", { name: "Subscription & billing" }).click();
  await expect(page).toHaveURL(/\/buyer\/billing$/);
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();

  const tokenBeforeReload = await token(page);
  expect(tokenBeforeReload).toBeTruthy();
  await page.reload();
  await expect(page).toHaveURL(/\/buyer\/billing$/);
  await expect(page.getByRole("heading", { name: "Plans & billing" })).toBeVisible();
  expect(await token(page)).toBe(tokenBeforeReload);

  const accessToken = await token(page);
  const headers = { Authorization: `Bearer ${accessToken}` };
  const me = await page.request.get(`${apiBase}/auth/me`, { headers });
  expect(me.status()).toBe(200);
  expect((await me.json()).data.organizationSlug).toBe(fixtures.organization.slug);
  const subscription = await page.request.get(`${apiBase}/billing/subscription?limit=10&offset=0`, { headers });
  expect(subscription.status()).toBe(200);
  const foreignOperation = await page.request.get(`${apiBase}/billing/checkout/${fixtures.foreignCheckoutOperationId}`, { headers });
  // The billing API intentionally hides foreign operation existence.
  expect(foreignOperation.status()).toBe(404);
  expect(providerRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});
