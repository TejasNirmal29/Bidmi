import { expect, test } from "@playwright/test";

const viewports = [
  { name: "large desktop", width: 1920, height: 1080 },
  { name: "wide desktop", width: 1440, height: 900 },
  { name: "desktop", width: 1024, height: 768 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "mobile", width: 375, height: 812 },
];
const loginPortals = [
  {
    key: "buyer",
    name: "Buyer",
    path: "/auth/buyer-login/qa-buyer-org",
    heading: "Buyer Login",
    emailPlaceholder: "Email Address",
  },
  {
    key: "vendor",
    name: "Vendor",
    path: "/auth/vendor-login/qa-vendor-org",
    heading: "Vendor Login",
    emailPlaceholder: "Vendor Email Address",
  },
  {
    key: "iravya-vendor",
    name: "Iravya Vendor",
    path: "/auth/vendor-login/iravya-supplier-browser-qa",
    heading: "Iravya Vendor Portal",
    emailPlaceholder: "Vendor Email Address",
  },
];
const buyerProtectedRoutes = [
  "/buyer/home",
  "/buyer/create-bid",
  "/buyer/bids/qa-placeholder-id/edit",
  "/buyer/all-bids",
  "/buyer/bids/qa-placeholder-id",
  "/buyer/vendors/create",
  "/buyer/vendors/qa-placeholder-id/edit",
  "/buyer/vendors/qa-placeholder-id",
  "/buyer/vendors",
  "/buyer/team/create",
  "/buyer/team/qa-placeholder-id/edit",
  "/buyer/team/qa-placeholder-id",
  "/buyer/team",
  "/buyer/budgets/create",
  "/buyer/budgets/qa-placeholder-id/edit",
  "/buyer/budgets/qa-placeholder-id",
  "/buyer/budgets",
  "/buyer/purchase-orders/old/new",
  "/buyer/purchase-orders/qa-placeholder-id",
  "/buyer/purchase-orders",
  "/buyer/reports",
  "/buyer/help",
  "/buyer/settings",
  "/buyer/billing",
  "/buyer/audit-logs",
  "/buyer/iravya-procurement/requests/qa-placeholder-id",
  "/buyer/iravya-procurement/create",
  "/buyer/iravya-procurement",
];
const vendorProtectedRoutes = [
  "/vendor/home",
  "/vendor/all-bids",
  "/vendor/bids/qa-placeholder-id",
  "/vendor/negotiations",
  "/vendor/awarded",
  "/vendor/purchase-orders",
  "/vendor/purchase-orders/qa-placeholder-id",
  "/vendor/profile",
  "/vendor/settings",
  "/vendor/reports",
  "/vendor/help",
];
const platformProtectedRoutes = [
  "/platform/home",
  "/platform/dashboard",
  "/platform/billing",
  "/platform/plans",
  "/platform/companies",
  "/platform/companies/new",
  "/platform/companies/qa-placeholder-id",
  "/platform/procurement-catalogs",
  "/platform/procurement-catalogs/new",
  "/platform/procurement-catalogs/qa-placeholder-id",
  "/platform/procurement-catalogs/qa-placeholder-id/categories/new",
  "/platform/procurement-catalogs/categories/qa-placeholder-id",
  "/platform/procurement-catalogs/categories/qa-placeholder-id/items/new",
  "/platform/admins",
  "/platform/audit-trail",
  "/platform/settings",
];
const localApiBaseUrl = (process.env.PLAYWRIGHT_API_BASE_URL ?? process.env.BIDMI_E2E_BACKEND_URL)?.replace(/\/$/, "");
if (!localApiBaseUrl) throw new Error("BIDMI_E2E_BACKEND_URL is required for isolated local API checks");

async function assertUnauthenticatedRoutes(page, routes, expectedPath, heading, allowReturnTo = false) {
  const expected = allowReturnTo
    ? new RegExp(`${expectedPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\?.*)?$`)
    : new RegExp(`${expectedPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

  // One true deep-link load proves server fallback and initial route protection.
  // Clear redux-persisted auth explicitly so this remains an unauthenticated case
  // even if the browser fixture is reused by a local runner between tests.
  await page.addInitScript(() => window.localStorage.removeItem("persist:root"));
  await page.goto(routes[0], { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(expected, { timeout: 30000 });
  await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 30000 });

  // Exercise remaining route patterns through React Router to avoid reloading the
  // complete Vite module graph for every path while keeping each guard asserted.
  for (const route of routes.slice(1)) {
    await page.evaluate((path) => {
      window.history.pushState({}, "", path);
      window.dispatchEvent(new window.PopStateEvent("popstate", { state: null }));
    }, route);
    await expect(page, `Protected route should redirect: ${route}`).toHaveURL(expected, { timeout: 30000 });
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible({ timeout: 30000 });
    if (allowReturnTo) {
      const returnTo = await page.evaluate(() => new URL(window.location.href).searchParams.get("returnTo"));
      expect(returnTo).toBe(route);
    }
  }
}

for (const portal of loginPortals) {
  for (const viewport of viewports) {
    test(`${portal.name} login renders and validates at ${viewport.name}`, async ({ page }, testInfo) => {
      const pageErrors = [];
      const consoleErrors = [];
      const failedRequests = [];
      const failedResponses = [];

      page.on("pageerror", (error) => pageErrors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") consoleErrors.push(message.text());
      });
      page.on("requestfailed", (request) => {
        failedRequests.push(`${request.method()} ${request.url()} ${request.failure()?.errorText ?? ""}`);
      });
      page.on("response", (response) => {
        if (response.status() >= 400) failedResponses.push(`${response.status()} ${response.url()}`);
      });

      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const response = await page.goto(portal.path);
      expect(response?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: portal.heading })).toBeVisible({ timeout: 30000 });
      await expect(page.getByPlaceholder(portal.emailPlaceholder)).toBeVisible();
      await expect(page.getByPlaceholder("Password")).toBeVisible();
      await expect(page.getByLabel("Organization slug")).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

      if (["desktop", "mobile"].includes(viewport.name)) {
        await page.screenshot({ path: testInfo.outputPath(`${portal.key}-${viewport.name}.png`), fullPage: true });
      }

      await page.getByRole("button", { name: "Sign In" }).click();
      await expect(page.getByText("Email is required")).toBeVisible();
      await expect(page.getByText("Password is required")).toBeVisible();
      expect(pageErrors).toEqual([]);
      expect({ consoleErrors, failedRequests, failedResponses }).toEqual({ consoleErrors: [], failedRequests: [], failedResponses: [] });
    });
  }
}

test("every discovered Buyer route redirects unauthenticated users to Buyer Login", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => globalThis.localStorage.clear());
  await assertUnauthenticatedRoutes(page, buyerProtectedRoutes, "/auth/buyer-login", "Buyer Login", true);
});

test("every discovered Vendor route redirects unauthenticated users to Vendor Login", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => globalThis.localStorage.clear());
  await assertUnauthenticatedRoutes(page, vendorProtectedRoutes, "/auth/vendor-login", "Vendor Login");
});

test("every discovered Platform route redirects unauthenticated users to Platform Login", async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => globalThis.localStorage.clear());
  await assertUnauthenticatedRoutes(page, platformProtectedRoutes, "/auth/platform", "Platform Super Admin");
});

test("secure generic login forms require tenant context and tenant links carry it", async ({ page }) => {
  test.skip(process.env.PLAYWRIGHT_EXPECT_PRODUCTION !== "1", "Requires a production-mode frontend bundle");

  for (const path of ["/auth/buyer-login", "/auth/vendor-login"]) {
    await page.goto(path);
    const tenantField = page.getByPlaceholder("Organization slug");
    await expect(tenantField).toHaveAttribute("placeholder", "Organization slug");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page.getByText("Organization slug is required")).toBeVisible();
  }

  await page.goto("/auth/buyer-login/qa-buyer-org");
  await expect(page.getByPlaceholder("Organization slug")).toHaveCount(0);
  await page.goto("/auth/vendor-login/iravya-supplier-browser-qa");
  await expect(page.getByPlaceholder("Organization slug")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Iravya Vendor Portal" })).toBeVisible();
});

test("local health, protected Buyer and Vendor APIs, and dev proxy boundaries", async ({ request }) => {
  const health = await request.get(`${localApiBaseUrl}/api/v1/health`);
  expect(health.status()).toBe(200);

  for (const endpoint of [
    "/api/v1/bid/rfqs",
    "/api/v1/bid/iravya-procurement/requests",
  ]) {
    const response = await request.get(`${localApiBaseUrl}${endpoint}`);
    expect(response.status(), endpoint).toBe(401);
    expect(await response.json()).toMatchObject({ success: false });
  }

  if (process.env.PLAYWRIGHT_EXPECT_PRODUCTION !== "1") {
    const proxiedHealth = await request.get("/api/v1/health");
    expect(proxiedHealth.status()).toBe(200);
    const retiredSourcingApi = await request.get("/api/v1/bid/vendor/iravya-procurement/sourcing");
    expect(retiredSourcingApi.status()).toBe(401);
  }
});
