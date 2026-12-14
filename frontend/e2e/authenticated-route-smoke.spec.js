import { createHmac } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, test } from "@playwright/test";

const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));

const buyerRoutes = [
  "/buyer/home", "/buyer/create-bid", "/buyer/bids/phase32-nonexistent/edit", "/buyer/all-bids", "/buyer/bids/phase32-nonexistent",
  "/buyer/vendors/create", "/buyer/vendors/phase32-nonexistent/edit", "/buyer/vendors/phase32-nonexistent", "/buyer/vendors",
  "/buyer/team/create", "/buyer/team/phase32-nonexistent/edit", "/buyer/team/phase32-nonexistent", "/buyer/team",
  "/buyer/budgets/create", "/buyer/budgets/phase32-nonexistent/edit", "/buyer/budgets/phase32-nonexistent", "/buyer/budgets",
  "/buyer/purchase-orders/old/new", "/buyer/purchase-orders/phase32-nonexistent", "/buyer/purchase-orders",
  "/buyer/reports", "/buyer/help", "/buyer/settings", "/buyer/audit-logs", "/buyer/billing",
  "/buyer/iravya-procurement/requests/phase32-nonexistent", "/buyer/iravya-procurement/create", "/buyer/iravya-procurement",
];
const vendorRoutes = [
  "/vendor/home", "/vendor/all-bids", "/vendor/bids/phase32-nonexistent", "/vendor/negotiations", "/vendor/awarded",
  "/vendor/purchase-orders", "/vendor/purchase-orders/phase32-nonexistent",
  "/vendor/profile", "/vendor/settings", "/vendor/reports", "/vendor/help",
];
const platformRoutes = [
  "/platform/home", "/platform/dashboard", "/platform/billing", "/platform/plans", "/platform/companies", "/platform/companies/new",
  "/platform/companies/phase32-nonexistent", "/platform/admins", "/platform/audit-trail", "/platform/settings",
  "/platform/iravya-procurement", "/platform/iravya-procurement/phase32-nonexistent", "/platform/iravya-procurement/phase32-nonexistent/pricing",
  "/platform/procurement-catalogs", "/platform/procurement-catalogs/new", "/platform/procurement-catalogs/phase32-nonexistent",
  "/platform/procurement-catalogs/phase32-nonexistent/categories/new", "/platform/procurement-catalogs/categories/phase32-nonexistent",
  "/platform/procurement-catalogs/categories/phase32-nonexistent/items/new",
];

async function login(page, portal, account, slug) {
  await page.goto(`/auth/${portal}-login/${slug}`);
  const form = page.locator("form").first();
  await form.getByPlaceholder(portal === "vendor" ? "Vendor Email Address" : "Email Address").fill(account.email);
  await form.getByPlaceholder("Password").fill(account.password);
  await form.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(portal === "vendor" ? /\/vendor\// : /\/buyer\/(?:home|billing)/, { timeout: 30_000 });
}

function totp(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let buffer = 0;
  let bits = 0;
  const bytes = [];
  for (const char of secret.toUpperCase().replace(/=+$/, "")) {
    const value = alphabet.indexOf(char);
    if (value < 0) throw new Error("Synthetic MFA fixture is invalid");
    buffer = (buffer << 5) | value;
    bits += 5;
    if (bits >= 8) { bits -= 8; bytes.push((buffer >> bits) & 0xff); }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function platformLogin(page) {
  const account = fixtures.platformAdminPhase15 ?? fixtures.platformAdmin;
  const wasAlreadyEnrolled = Boolean(account.mfaSecret);
  await page.goto("/auth/platform");
  const form = page.locator("form").first();
  await form.getByPlaceholder("Email Address").fill(account.email);
  await form.getByPlaceholder("Password").fill(account.password);
  await form.locator('button[type="submit"]').click();
  await expect(page).toHaveURL(/\/(auth\/platform-mfa|platform\/home)$/, { timeout: 30_000 });
  if (/\/platform\/home$/.test(page.url())) {
    return;
  }
  if (!account.mfaSecret) {
    const setup = page.waitForResponse((response) => response.url().endsWith("/auth/mfa/setup/init") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Set up authenticator app" }).click();
    account.mfaSecret = (await (await setup).json()).data.manualSecret;
    expect(account.mfaSecret).toBeTruthy();
    // The guarded runner's fixture is disposable and shared by worker restarts.
    // Persist the synthetic secret so a failed test cannot leave a newly-enrolled
    // MFA identity unusable by the next test process.
    await writeFile(fixturePath, JSON.stringify(fixtures, null, 2));
  }
  let remaining = 30_000 - (Date.now() % 30_000);
  if (remaining < 5_000) await page.waitForTimeout(remaining + 250);
  await page.getByPlaceholder("000000").fill(totp(account.mfaSecret));
  const verify = page.getByRole("button", { name: wasAlreadyEnrolled ? "Verify and continue" : "Verify and enable MFA" });
  await verify.click();
  if (!wasAlreadyEnrolled) {
    await page.getByRole("button", { name: "I saved these codes" }).click();
  }
  await expect(page).toHaveURL(/\/platform\/home$/, { timeout: 30_000 });
}

async function openBatch(page, routes, label) {
  test.setTimeout(180_000);
  const pageErrors = [];
  const failedRequests = [];
  const serverErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) => failedRequests.push(`${request.method()} ${new URL(request.url()).pathname}`));
  page.on("response", (response) => { if (response.status() >= 500) serverErrors.push(`${response.status()} ${new URL(response.url()).pathname}`); });

  for (const route of routes) {
    const response = await page.goto(route, { waitUntil: "domcontentloaded" });
    expect(response?.status(), `${label} document response for ${route}`).toBe(200);
    // Editing a nonexistent Buyer vendor redirects to the directory after the
    // API confirms the record is missing. Wait for that documented destination
    // before inspecting rendered content instead of sampling during navigation.
    const expectedRoute = route === "/buyer/vendors/phase32-nonexistent/edit" ? "/buyer/vendors" : route;
    await expect(page).toHaveURL(new RegExp(`${expectedRoute.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), { timeout: 20_000 });
    if (route === "/buyer/vendors/phase32-nonexistent/edit") {
      await expect(page.getByRole("heading", { name: "Vendors", exact: true })).toBeVisible({ timeout: 20_000 });
    }
    await expect(page.locator("#root")).not.toBeEmpty({ timeout: 20_000 });
    await expect(page.locator("body")).not.toContainText("Sorry, the page you visited does not exist.");
    const text = (await page.locator("#root").innerText()).trim();
    expect(text.length, `${label} rendered meaningful route content at ${route}`).toBeGreaterThan(4);
    if (["/buyer/home", "/vendor/home", "/platform/home"].includes(route)) {
      const search = page.getByRole("combobox", { name: /Search modules/ });
      await expect(search).toBeVisible();
      await expect(page.locator(".home-page-shell .ant-card").first()).toBeVisible();
      await search.fill("phase32-no-such-module");
      await expect(page.getByText(/No matching screens or subcategories found/)).toBeVisible();
      await search.fill("");
      await expect(page.locator(".home-page-shell .ant-card").first()).toBeVisible();
    } else {
      await expect(page.getByRole("heading").first(), `${label} rendered a page heading at ${route}`).toBeVisible({ timeout: 20_000 });
    }
  }
  expect(pageErrors, `${label} uncaught browser exceptions`).toEqual([]);
  expect(serverErrors, `${label} API/server 5xx responses`).toEqual([]);
  // Failed requests are retained in the test output for diagnosis; a route can
  // deliberately show an empty state for a synthetic nonexistent detail ID.
  test.info().annotations.push({ type: "failed-requests", description: failedRequests.join("; ") || "none" });
}

for (let batch = 0; batch < 3; batch += 1) {
  const start = batch * 10;
  const routes = buyerRoutes.slice(start, start + 10);
  test(`authenticated Buyer route batch ${batch + 1}/3 renders ${routes.length} route patterns`, async ({ page }) => {
    await login(page, "buyer", fixtures.buyer, fixtures.organization.slug);
    await openBatch(page, routes, `Buyer batch ${batch + 1}`);
  });
}

for (let batch = 0; batch < 2; batch += 1) {
  const start = batch * 6;
  const routes = vendorRoutes.slice(start, start + 6);
  test(`authenticated Vendor route batch ${batch + 1}/2 renders ${routes.length} route patterns`, async ({ page }) => {
    await login(page, "vendor", fixtures.vendor, fixtures.organization.slug);
    await openBatch(page, routes, `Vendor batch ${batch + 1}`);
  });
}

test("Platform Admin Procurement remains available and only sourcing surfaces are retired", async ({ page }) => {
  await platformLogin(page);
  await page.goto("/platform/home");
  await expect(page.getByText("Vendor Sourcing", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Vendor Sourcing Portal", { exact: true })).toHaveCount(0);
  const dashboardSearch = page.getByRole("combobox", { name: /Search modules/ });
  await expect(dashboardSearch).toBeVisible();
  await dashboardSearch.fill("");
  await expect(page.getByText("Iravya Procurement", { exact: true })).toBeVisible();
  await page.getByText("Iravya Procurement", { exact: true }).click();
  await expect(page).toHaveURL(/\/platform\/iravya-procurement$/);
  await expect(page.getByRole("heading", { name: "Iravya Procurement" })).toBeVisible();

  for (const route of [
    "/platform/iravya-procurement/phase32-nonexistent/sourcing",
    "/platform/vendors",
    "/platform/vendors/new",
  ]) {
    await page.goto(route, { waitUntil: "domcontentloaded" });
    await expect(page.getByText("Sorry, the page you visited does not exist.")).toBeVisible();
  }

  const persisted = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") ?? "{}");
    return typeof root.auth === "string" ? JSON.parse(root.auth) : root.auth;
  });
  const response = await page.request.get("/api/v1/platform/iravya-procurement/requests/phase32-nonexistent/sourcing", {
    headers: { Authorization: `Bearer ${persisted?.accessToken}` },
  });
  expect([403, 404], "retired Platform sourcing assignment API remains unavailable").toContain(response.status());
});

test("Iravya Vendor has no sourcing workflow or assignment API", async ({ page, browser }) => {
  await login(page, "vendor", fixtures.iravyaVendor, fixtures.iravyaVendorOrganization?.slug ?? fixtures.organization.slug);
  await page.goto("/vendor/home");
  const dashboardSearch = page.getByRole("combobox", { name: /Search modules/ });
  await expect(dashboardSearch).toBeVisible();
  await dashboardSearch.fill("");
  // The profile tile is intentionally hidden from the home grid; the route
  // itself remains directly accessible to the authenticated Vendor.
  await expect(page.getByText("Company Profile", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Assigned Procurement Items", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Iravya Sourcing", { exact: true })).toHaveCount(0);
  await page.goto("/vendor/profile");
  await expect(page.getByRole("heading", { name: "Company Profile" })).toBeVisible();
  const persisted = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") ?? "{}");
    return typeof root.auth === "string" ? JSON.parse(root.auth) : root.auth;
  });
  const retiredApi = await page.request.get("/api/v1/bid/vendor/iravya-procurement/sourcing", {
    headers: { Authorization: `Bearer ${persisted?.accessToken}` },
  });
  expect([403, 404], "retired Iravya Vendor sourcing API stays inaccessible").toContain(retiredApi.status());
  const assignedItems = await page.request.get("/api/v1/bid/vendor/iravya-procurement/items", {
    headers: { Authorization: `Bearer ${persisted?.accessToken}` },
  });
  expect([403, 404], "Iravya Vendor cannot receive sourcing assignments").toContain(assignedItems.status());
  await page.goto("/vendor/iravya-procurement/sourcing");
  await expect(page.getByText("Sorry, the page you visited does not exist.")).toBeVisible();

  const regularVendorPage = await browser.newPage();
  await login(regularVendorPage, "vendor", fixtures.vendor, fixtures.organization.slug);
  const regularVendorToken = await regularVendorPage.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") ?? "{}");
    const auth = typeof root.auth === "string" ? JSON.parse(root.auth) : root.auth;
    return auth?.accessToken;
  });
  const denied = await regularVendorPage.request.get("/api/v1/bid/vendor/iravya-procurement/items", {
    headers: { Authorization: `Bearer ${regularVendorToken}` },
  });
  expect([403, 404], "the vendor assignment workflow is unavailable to every vendor").toContain(denied.status());
  await regularVendorPage.close();
});

test(`MFA-authenticated Platform Admin route smoke renders ${platformRoutes.length} route patterns`, async ({ page }) => {
  await platformLogin(page);
  await openBatch(page, platformRoutes, "Platform Admin");
});
