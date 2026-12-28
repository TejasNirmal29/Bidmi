import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const api = process.env.BIDMI_E2E_BACKEND_URL;
const captureFile = process.env.PHASE31_FAKE_EMAIL_CAPTURE;

async function messages(email) {
  let text = "";
  try { text = await readFile(captureFile, "utf8"); } catch { return []; }
  return text.split(/\r?\n/).filter(Boolean).flatMap(line => {
    try { const message = JSON.parse(line); return message.to === email && message.template === "REGISTRATION_VERIFICATION" ? [message] : []; }
    catch { return []; }
  });
}

test("buyers select only organizations matching their password", async ({ page, request }) => {
  const email = `slugfree-${Date.now()}@example.invalid`;
  const password = "StrongBuyerPass9!";
  const names = ["First Test Organization", "Second Test Organization", "Different Password Organization"];
  for (let i = 0; i < names.length; i++) {
    const response = await request.post(`${api}/api/v1/auth/customer-registration`, {
      data: { name: "Test Buyer", email, password: i === 2 ? "DifferentPass9!" : password, organizationName: names[i] },
    });
    expect(response.ok()).toBeTruthy();
    await expect.poll(async () => (await messages(email)).length).toBe(i + 1);
    const message = (await messages(email))[i];
    const token = new URL(message.payload.verificationUrl).hash.slice("#token=".length);
    const verified = await request.post(`${api}/api/v1/auth/customer-registration/verify`, { data: { token } });
    expect(verified.ok()).toBeTruthy();
  }
  await page.goto("/auth/buyer-login");
  await page.getByRole("textbox", { name: "Email Address" }).fill(email);
  await page.getByPlaceholder("Password").fill(password);
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page.getByText("Choose an organization")).toBeVisible();
  await page.getByLabel("Organization", { exact: true }).click();
  await expect(page.getByText(names[2], { exact: true })).toHaveCount(0);
  await page.locator(".ant-select-item-option").filter({ hasText: names[1] }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/buyer\/home/);
  const accessToken = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
  const me = await request.get(`${api}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${accessToken}` } });
  expect((await me.json()).data.organizationName).toBe(names[1]);
});

test("vendor signs in without a portal ID and old links redirect", async ({ page }) => {
  const fixture = JSON.parse(await readFile(process.env.PHASE14_FIXTURE_FILE, "utf8"));
  await page.goto("/auth/vendor-login/old-portal");
  await expect(page).toHaveURL(/\/auth\/vendor-login$/);
  await page.getByPlaceholder("Email Address").fill(fixture.vendor.email);
  await page.getByPlaceholder("Password").fill(fixture.vendor.password);
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page).toHaveURL(/\/vendor\/home/);
});
