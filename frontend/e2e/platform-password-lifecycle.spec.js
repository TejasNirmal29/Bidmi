import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));
const require = createRequire(path.resolve("../backend/package.json"));
const { generate: generateTotp } = require("otplib");

async function submitPlatformLogin(page, email, password) {
  await page.goto("/auth/platform");
  const form = page.locator("form").first();
  await form.getByPlaceholder("Email Address").fill(email);
  await form.getByPlaceholder("Password").fill(password);
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/platform/login"),
  );
  await form.locator('button[type="submit"]').click();
  const response = await responsePromise;
  let payload = {};
  try { payload = await response.json(); } catch {}
  return { response, payload };
}

test("Platform Admin password update accepts the new password and rejects the old one", async ({ browser }) => {
  test.setTimeout(150_000);
  const account = fixtures.platformAdminPhase15 ?? fixtures.platformAdmin;
  expect(account?.email).toBeTruthy();
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL });
  const page = await context.newPage();
  try {
    const initial = await submitPlatformLogin(page, account.email, account.password);
    expect(initial.response.status(), JSON.stringify(initial.payload)).toBe(200);
    const loginData = initial.payload.data ?? {};
    let mfaSecret = account.mfaSecret;
    if (loginData.mfaSetupRequired) {
      await expect(page).toHaveURL(/\/auth\/platform-mfa$/);
      const initPromise = page.waitForResponse((response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/mfa/setup/init"),
      );
      await page.getByRole("button", { name: "Set up authenticator app" }).click();
      const initResponse = await initPromise;
      expect(initResponse.status(), await initResponse.text()).toBe(200);
      mfaSecret = (await initResponse.json()).data.manualSecret;
      expect(mfaSecret).toBeTruthy();
      const confirmPromise = page.waitForResponse((response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/mfa/setup/confirm"),
      );
      await page.getByPlaceholder("000000").fill(await generateTotp({ secret: mfaSecret }));
      await page.getByRole("button", { name: "Verify and enable MFA" }).click();
      const confirmed = await confirmPromise;
      expect(confirmed.status(), await confirmed.text()).toBe(200);
      await page.getByRole("button", { name: "I saved these codes" }).click();
    } else if (loginData.mfaRequired) {
      expect(mfaSecret, "the isolated fixture must include the enrolled Platform Admin MFA secret").toBeTruthy();
      await page.getByPlaceholder("000000").fill(await generateTotp({ secret: mfaSecret }));
      const verifyPromise = page.waitForResponse((response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/mfa/verify"),
      );
      await page.getByRole("button", { name: "Verify and continue" }).click();
      expect((await verifyPromise).status()).toBe(200);
    }
    await expect(page).toHaveURL(/\/platform\/home$/);

    const newPassword = `SyntheticPlatform${Date.now()}A!`;
    await page.goto("/platform/settings?tab=password");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await page.getByLabel("Current Password").fill(account.password);
    await page.getByLabel("New Password").fill(newPassword);
    await page.getByLabel("Confirm Password").fill(newPassword);
    const changePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/change-password"),
    );
    await page.getByRole("button", { name: "Update password" }).click();
    const changed = await changePromise;
    expect(changed.status(), await changed.text()).toBe(200);
    await expect(page.getByText("Password updated", { exact: true })).toBeVisible();

    const checkCredential = async (password) => {
      const loginContext = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL });
      const loginPage = await loginContext.newPage();
      try {
        return await submitPlatformLogin(loginPage, account.email, password);
      } finally {
        await loginContext.close();
      }
    };
    const oldCredential = await checkCredential(account.password);
    expect(oldCredential.response.status(), JSON.stringify(oldCredential.payload)).toBe(401);
    const newCredential = await checkCredential(newPassword);
    expect(newCredential.response.status(), JSON.stringify(newCredential.payload)).toBe(200);
    expect(newCredential.payload.data?.mfaRequired || newCredential.payload.data?.mfaSetupRequired || newCredential.payload.data?.tokens?.accessToken).toBeTruthy();
  } finally {
    await context.close();
  }
});
