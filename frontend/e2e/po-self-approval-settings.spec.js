import { expect, test } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));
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
