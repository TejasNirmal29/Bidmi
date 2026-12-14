import { expect, test } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");

test("MFA-authenticated Platform Admin recovers an eligible missed Basic trial and Buyer receives it", async ({ browser }) => {
  const adminState = process.env.PLAYWRIGHT_BILLING_PLATFORM_STATE;
  const backendUrl = process.env.BIDMI_E2E_BACKEND_URL;
  const databaseUrl = process.env.DATABASE_URL;
  test.skip(!adminState || !backendUrl || !databaseUrl, "Requires the guarded disposable Phase 31 admin and database fixtures");

  const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));
  const recovery = fixtures.phase31TrialRecovery;
  expect(recovery?.organization?.slug).toMatch(/^phase31-trial-recovery-/);
  const outputDirectory = path.resolve(process.env.PLAYWRIGHT_OUTPUT_DIR ?? "test-results/platform-trial-management");

  const adminContext = await browser.newContext({ storageState: adminState });
  const adminPage = await adminContext.newPage();
  try {
    await adminPage.goto("/platform/billing");
    await expect(adminPage.getByRole("heading", { name: "Core billing operations" })).toBeVisible();
    await adminPage.getByRole("tab", { name: "Basic trials" }).click();

    const row = adminPage.locator("tr").filter({ hasText: recovery.organization.slug });
    await expect(row).toBeVisible();
    await expect(row.getByRole("button", { name: "Recover eligible trial" })).toBeEnabled();
    await row.getByRole("button", { name: "Recover eligible trial" }).click();
    const dialog = adminPage.getByRole("dialog");
    await expect(dialog).toContainText(recovery.organization.name);
    await dialog.getByRole("textbox", { name: "Trial recovery reason" }).fill("Verified signup missed the approved activation flow");
    const recoveryResponse = adminPage.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/platform/billing/trials/organizations/${recovery.organization.id}/recover`));
    await dialog.getByRole("button", { name: "Start 30-day trial" }).click();
    const response = await recoveryResponse;
    expect(response.status()).toBe(200);
    const responseBody = await response.json();
    expect(responseBody.data.status).toBe("TRIALING");
    expect(responseBody.data.trialEndsAt).toBeTruthy();
    await expect(dialog).toBeHidden();

    const adminToken = await adminPage.evaluate(() => {
      const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
      return JSON.parse(root.auth || "{}").accessToken;
    });
    const inventoryResponse = await adminPage.request.get(`${backendUrl}/api/v1/platform/billing/trials?search=${encodeURIComponent(recovery.organization.slug)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(inventoryResponse.status()).toBe(200);
    const inventory = (await inventoryResponse.json()).data.items.find((item) => item.organizationId === recovery.organization.id);
    expect(inventory).toMatchObject({ trialManagementStatus: "ACTIVE", recoveryEligible: false, previousTrialCount: 1 });
    expect(inventory.trialStartedAt).toBeTruthy();
    expect(inventory.trialEndsAt).toBeTruthy();
    expect(new Date(inventory.trialEndsAt).getTime() - new Date(inventory.trialStartedAt).getTime()).toBe(30 * 86_400_000);
    await expect(adminPage.getByRole("button", { name: "Recover eligible trial" })).toHaveCount(0);

    await mkdir(outputDirectory, { recursive: true });
    await adminPage.screenshot({ path: path.join(outputDirectory, "platform-trial-recovery-desktop.png"), fullPage: true });
    await adminPage.setViewportSize({ width: 375, height: 812 });
    expect(await adminPage.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= window.innerWidth + 2)).toBe(true);
    await adminPage.screenshot({ path: path.join(outputDirectory, "platform-trial-recovery-mobile.png"), fullPage: true });

    await adminPage.setViewportSize({ width: 1440, height: 900 });
    const auditTab = adminPage.getByRole("tab", { name: "Billing audit" });
    await auditTab.focus();
    await auditTab.press("Enter");
    await expect(auditTab).toHaveAttribute("aria-selected", "true");
    const auditResponse = await adminPage.request.get(`${backendUrl}/api/v1/platform/billing/audit?search=${encodeURIComponent(recovery.organization.slug)}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(auditResponse.status()).toBe(200);
    const auditItems = (await auditResponse.json()).data.items;
    expect(auditItems).toContainEqual(expect.objectContaining({ action: "PLATFORM_ADMIN_TRIAL_RECOVERY", organizationSlug: recovery.organization.slug }));
  } finally {
    await adminContext.close();
  }

  const buyerContext = await browser.newContext();
  const buyerPage = await buyerContext.newPage();
  try {
    await buyerPage.goto(`/auth/buyer-login/${encodeURIComponent(recovery.organization.slug)}`);
    await buyerPage.getByPlaceholder("Email Address").fill(recovery.account.email);
    await buyerPage.getByPlaceholder("Password").fill(recovery.account.password);
    await buyerPage.getByRole("button", { name: "Sign In", exact: true }).click();
    await expect(buyerPage).toHaveURL(/\/buyer\/home/);
    const welcome = buyerPage.getByRole("dialog");
    await expect(welcome.getByRole("heading", { name: /Welcome to BID MI! Your 30-day Basic free trial is active/ })).toBeVisible();
    await mkdir(outputDirectory, { recursive: true });
    await buyerPage.screenshot({ path: path.join(outputDirectory, "recovered-buyer-welcome-desktop.png"), fullPage: true });
    await welcome.getByRole("button", { name: "Continue with Free Basic Trial" }).click();
    await expect(welcome).toBeHidden();
    await expect(buyerPage.getByRole("button", { name: /Basic trial · \d+ days left · Review plans/ })).toBeVisible();
    await buyerPage.setViewportSize({ width: 375, height: 812 });
    expect(await buyerPage.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) <= window.innerWidth + 2)).toBe(true);
    await buyerPage.screenshot({ path: path.join(outputDirectory, "recovered-buyer-trial-mobile.png"), fullPage: true });
  } finally {
    await buyerContext.close();
  }
});
