import { expect, test } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));
const require = createRequire(path.resolve("../backend/package.json"));
const { generate: generateTotp } = require("otplib");
const screenshotDirectory = path.resolve("test-results", "po-self-approval");

async function login(page, target = { organization: fixtures.organization, account: fixtures.buyer }) {
  await page.goto(`/auth/buyer-login/${target.organization.slug}`);
  await page.getByPlaceholder("Email Address").fill(target.account.email);
  await page.getByPlaceholder("Password").fill(target.account.password);
  const loginResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/v1/auth/buyer/login"),
  );
  await page.getByRole("button", { name: /sign in/i }).click();
  expect((await loginResponse).status()).toBe(200);
  await expect(page).toHaveURL(/\/buyer\/home/);
}

async function openApprovalSettings(page) {
  await page.goto("/buyer/settings?tab=organization");
  await expect(page.getByText("Approval Workflow", { exact: true })).toBeVisible();
  return page.getByRole("switch", { name: "Allow administrator self-approval" });
}

async function setPolicy(page, enabled) {
  const toggle = page.getByRole("switch", { name: "Allow administrator self-approval" });
  const current = await toggle.getAttribute("aria-checked");
  if ((current === "true") === enabled) return;
  const saved = page.waitForResponse((response) =>
    response.request().method() === "PATCH" &&
    new URL(response.url()).pathname.endsWith("/api/v1/bid/options/po-branding"),
  );
  await toggle.click();
  const response = await saved;
  const payload = await response.json();
  expect(response.status(), JSON.stringify(payload)).toBe(200);
  expect(payload.data.allowAdminSelfApproval).toBe(enabled);
  await expect(toggle).toHaveAttribute("aria-checked", String(enabled));
  console.log(`PO_SELF_APPROVAL_UI_API ${JSON.stringify({ status: response.status(), allowAdminSelfApproval: payload.data.allowAdminSelfApproval })}`);
}

test("Organization approval setting saves, survives refresh and a fresh login", async ({ browser }) => {
  test.setTimeout(90_000);
  await mkdir(screenshotDirectory, { recursive: true });
  const firstContext = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, viewport: { width: 1440, height: 900 } });
  const page = await firstContext.newPage();
  try {
    await login(page);
    const toggle = await openApprovalSettings(page);
    await expect(toggle).not.toBeChecked();
    await page.screenshot({ path: path.join(screenshotDirectory, "organization-approval-disabled-desktop.png"), fullPage: true });

    await setPolicy(page, true);
    await page.reload();
    const afterRefresh = await openApprovalSettings(page);
    await expect(afterRefresh).toBeChecked();
    await page.screenshot({ path: path.join(screenshotDirectory, "organization-approval-enabled-desktop.png"), fullPage: true });
  } finally {
    await firstContext.close();
  }

  const reauthenticatedContext = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, viewport: { width: 1440, height: 900 } });
  const reauthenticatedPage = await reauthenticatedContext.newPage();
  try {
    await login(reauthenticatedPage);
    const toggle = await openApprovalSettings(reauthenticatedPage);
    await expect(toggle).toBeChecked();
    await setPolicy(reauthenticatedPage, false);
    await reauthenticatedPage.reload();
    await expect(await openApprovalSettings(reauthenticatedPage)).not.toBeChecked();
  } finally {
    await reauthenticatedContext.close();
  }
});

test("Organization approval setting remains usable on mobile without horizontal overflow", async ({ browser }) => {
  test.setTimeout(60_000);
  await mkdir(screenshotDirectory, { recursive: true });
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, viewport: { width: 375, height: 812 } });
  const page = await context.newPage();
  try {
    await login(page);
    const toggle = await openApprovalSettings(page);
    await expect(toggle).toBeEnabled();
    await expect(page.getByText(/Allow authorized organization administrators to approve Purchase Orders/i)).toBeVisible();
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
    await page.screenshot({ path: path.join(screenshotDirectory, "organization-approval-mobile.png"), fullPage: true });
    console.log(`PO_SELF_APPROVAL_MOBILE ${JSON.stringify(dimensions)}`);
  } finally {
    await context.close();
  }
});

test("Basic free-trial administrator can configure PO self-approval without changing trial access", async ({ browser }) => {
  test.setTimeout(90_000);
  test.skip(!fixtures.phase31TrialBilling, "Requires the runner's isolated approved Basic trial fixture");
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  try {
    await login(page, { organization: fixtures.phase31TrialBilling.organization, account: fixtures.phase31TrialBilling.account });
    const welcomeHeading = page.getByRole("heading", { name: /Welcome to BID MI! Your 30-day Basic free trial is active/ });
    await expect(welcomeHeading).toBeVisible();
    await page.getByRole("button", { name: "Continue with Free Basic Trial" }).click();
    await expect(welcomeHeading).toBeHidden();
    await page.goto("/buyer/settings?tab=organization");
    const toggle = page.getByRole("switch", { name: "Allow administrator self-approval" });
    await expect(toggle).not.toBeChecked();
    await toggle.click();
    await expect(toggle).toBeChecked();
    await page.goto("/buyer/billing");
    await expect(page.getByText("Trial active", { exact: true })).toBeVisible();
    await expect(page.getByText("Trial ends", { exact: true })).toBeVisible();
    await expect(page.getByText(/No payment required/i)).toBeVisible();
    await page.screenshot({ path: path.join(screenshotDirectory, "basic-trial-billing-self-approval.png"), fullPage: true });
  } finally {
    await context.close();
  }
});

test("Organization profile and department categories validate and persist", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  try {
    await login(page);
    const token = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("persist:root")).auth).accessToken);
    const stamp = String(Date.now());
    const companyName = `Synthetic Settings QA ${stamp.slice(-7)}`;
    const website = `https://settings-${stamp}.example.invalid`;

    await page.goto("/buyer/settings?tab=organization");
    await expect(page.getByText("Organization profile", { exact: true })).toBeVisible();
    await page.getByLabel("Legal/business name").fill(companyName);
    await page.getByLabel("Website").fill("not a valid website");
    await page.getByRole("button", { name: "Save organization" }).click();
    await expect(page.getByText("Enter a valid website URL", { exact: true })).toBeVisible();
    const invalidProfileRead = await page.request.get("/api/v1/bid/options/po-branding", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(invalidProfileRead.status()).toBe(200);
    expect((await invalidProfileRead.json()).data.companyName).not.toBe(companyName);

    await page.getByLabel("Website").fill(website);
    await page.getByLabel("Primary contact").fill("Synthetic QA Contact");
    const profileSavePromise = page.waitForResponse((response) =>
      response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith("/api/v1/bid/options/po-branding"));
    await page.getByRole("button", { name: "Save organization" }).click();
    const profileSave = await profileSavePromise;
    expect(profileSave.status(), await profileSave.text()).toBe(200);
    await page.reload();
    await expect(page.getByLabel("Legal/business name")).toHaveValue(companyName);
    await expect(page.getByLabel("Website")).toHaveValue(website);
    await expect(page.getByLabel("Primary contact")).toHaveValue("Synthetic QA Contact");

    const department = `QA Department ${stamp.slice(-6)}`;
    const category = `QA Category ${stamp.slice(-6)}`;
    await page.goto("/buyer/settings?tab=lists");
    await expect(page.getByText("Departments", { exact: true })).toBeVisible();
    const departmentInput = page.getByPlaceholder("Add a department");
    await departmentInput.fill(department);
    await departmentInput.press("Enter");
    await page.getByRole("row").filter({ hasText: department }).click();
    await page.getByRole("button", { name: "Save lists" }).click();
    await expect(page.getByText(`Add categories for ${department}`, { exact: true })).toBeVisible();

    const categoryInput = page.getByPlaceholder("Add a category");
    await categoryInput.fill(category);
    await categoryInput.press("Enter");
    const listsSavePromise = page.waitForResponse((response) =>
      response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith("/api/v1/bid/options/rfq-lists"));
    await page.getByRole("button", { name: "Save lists" }).click();
    const listsSave = await listsSavePromise;
    expect(listsSave.status(), await listsSave.text()).toBe(200);

    const optionsResponse = await page.request.get("/api/v1/bid/options/rfq-form", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(optionsResponse.status()).toBe(200);
    const optionsPayload = await optionsResponse.json();
    const options = optionsPayload.data ?? optionsPayload;
    expect(options.departments.map((item) => typeof item === "string" ? item : item.value ?? item.label)).toContain(department);
    expect(options.departmentCategories[department]).toContain(category);

    await page.reload();
    const departmentRow = page.getByRole("row").filter({ hasText: department });
    await expect(departmentRow).toBeVisible();
    await departmentRow.click();
    await expect(page.getByRole("row").filter({ hasText: category })).toBeVisible();
    await page.setViewportSize({ width: 375, height: 812 });
    const dimensions = await page.evaluate(() => ({ viewport: document.documentElement.clientWidth, content: document.documentElement.scrollWidth }));
    expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport);
  } finally {
    await context.close();
  }
});

test("Purchase order address, approval threshold, and default terms persist", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  try {
    await login(page);
    const token = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("persist:root")).auth).accessToken);
    const stamp = String(Date.now()).slice(-7);
    const companyName = `Synthetic PO QA ${stamp}`;
    const streetAddress = `${stamp} Synthetic PO Test Road`;
    const termsTitle = `Synthetic Terms ${stamp}`;
    const termsClause = `Synthetic PO payment clause ${stamp}`;

    await page.goto("/buyer/settings?tab=po-pdf");
    await expect(page.getByText("Company address", { exact: true })).toBeVisible();
    await page.getByLabel("Company name").fill(companyName);
    await page.getByLabel("Street address").fill(streetAddress);
    await page.getByLabel("City").fill("Synthetic City");
    await page.getByLabel("State").fill("Synthetic State");
    await page.getByLabel("PIN code").fill("411001");
    const addressSavePromise = page.waitForResponse((response) =>
      response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith("/api/v1/bid/options/po-branding"));
    await page.getByRole("button", { name: "Save company address" }).click();
    const addressSave = await addressSavePromise;
    expect(addressSave.status(), await addressSave.text()).toBe(200);

    const thresholdSavePromise = page.waitForResponse((response) =>
      response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith("/api/v1/bid/options/po-branding"));
    const threshold = page.getByRole("spinbutton");
    await threshold.fill("25000");
    await threshold.press("Tab");
    const thresholdSave = await thresholdSavePromise;
    expect(thresholdSave.status(), await thresholdSave.text()).toBe(200);
    expect(Number((await thresholdSave.json()).data.poApprovalThreshold)).toBe(25000);

    await page.getByPlaceholder("Terms of Purchase").fill(termsTitle);
    await page.getByPlaceholder(/^Clause 1/).fill(termsClause);
    const termsSavePromise = page.waitForResponse((response) =>
      response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith("/api/v1/bid/options/po-branding"));
    await page.getByRole("button", { name: "Save terms", exact: true }).click();
    const termsSave = await termsSavePromise;
    expect(termsSave.status(), await termsSave.text()).toBe(200);

    const persisted = await page.request.get("/api/v1/bid/options/po-branding", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(persisted.status()).toBe(200);
    const branding = (await persisted.json()).data;
    expect(branding.companyName).toBe(companyName);
    expect(branding.companyAddress).toBe(streetAddress);
    expect(branding.companyCity).toBe("Synthetic City");
    expect(branding.companyState).toBe("Synthetic State");
    expect(branding.companyPincode).toBe("411001");
    expect(Number(branding.poApprovalThreshold)).toBe(25000);
    expect(branding.poDefaultTerms).toContain(termsTitle);
    expect(branding.poDefaultTerms).toContain(termsClause);

    await page.reload();
    await expect(page.getByLabel("Company name")).toHaveValue(companyName);
    await expect(page.getByLabel("Street address")).toHaveValue(streetAddress);
    await expect(page.getByRole("spinbutton")).toHaveValue("25000");
    await expect(page.getByPlaceholder("Terms of Purchase")).toHaveValue(termsTitle);
    await expect(page.getByPlaceholder(/^Clause 1/)).toHaveValue(termsClause);
  } finally {
    await context.close();
  }
});

test("Buyer administrator can enable, verify, and disable MFA with an authenticator code", async ({ browser }) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  try {
    await login(page);
    const token = await page.evaluate(() => JSON.parse(JSON.parse(localStorage.getItem("persist:root")).auth).accessToken);
    await page.goto("/buyer/settings?tab=security");
    await expect(page.getByText("Two-Factor Authentication", { exact: true })).toBeVisible();

    const setupPromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/mfa/setup/init-session"));
    await page.getByRole("button", { name: "Set up authenticator app", exact: true }).click();
    const setupResponse = await setupPromise;
    expect(setupResponse.status(), await setupResponse.text()).toBe(200);
    const setup = (await setupResponse.json()).data;
    expect(setup.manualSecret).toBeTruthy();

    const confirmPromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/mfa/setup/confirm-session"));
    await page.getByLabel("Verification code").fill(await generateTotp({ secret: setup.manualSecret }));
    await page.getByRole("button", { name: "Verify and enable MFA", exact: true }).click();
    const confirmResponse = await confirmPromise;
    expect(confirmResponse.status(), await confirmResponse.text()).toBe(200);
    const confirmed = (await confirmResponse.json()).data;
    expect(confirmed.backupCodes).toHaveLength(10);
    await expect(page.getByRole("dialog", { name: "Save your MFA backup codes" })).toBeVisible();
    await page.getByRole("button", { name: "I saved these codes", exact: true }).click();

    const enabledStatusResponse = await page.request.get("/api/v1/auth/mfa/status", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(enabledStatusResponse.status()).toBe(200);
    expect((await enabledStatusResponse.json()).data).toMatchObject({ mfaEnabled: true, backupCodesRemaining: 10 });

    const disablePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/mfa/disable"));
    await page.getByLabel("Current password", { exact: true }).fill(fixtures.buyer.password);
    await page.getByLabel("Authenticator code", { exact: true }).fill(await generateTotp({ secret: setup.manualSecret }));
    await page.getByRole("button", { name: "Disable MFA", exact: true }).click();
    const disableResponse = await disablePromise;
    expect(disableResponse.status(), await disableResponse.text()).toBe(200);

    const disabledStatusResponse = await page.request.get("/api/v1/auth/mfa/status", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(disabledStatusResponse.status()).toBe(200);
    expect((await disabledStatusResponse.json()).data).toMatchObject({ mfaEnabled: false, backupCodesRemaining: 0 });
  } finally {
    await context.close();
  }
});
