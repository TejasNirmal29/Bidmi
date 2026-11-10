import { chromium, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const runtimePath = process.argv[2];
if (!runtimePath) throw new Error("Pass the persistent runner runtime.json path");
const runtime = JSON.parse(await readFile(runtimePath, "utf8"));
const fixtures = JSON.parse(await readFile(runtime.fixturePath, "utf8"));
const stateDirectory = process.env.PHASE2_STORAGE_STATE_DIRECTORY ?? runtime.stateDirectory;
const outputDirectory = path.join(runtime.artifactDirectory, `action-run-${new Date().toISOString().replaceAll(":", "-")}`);
await mkdir(outputDirectory, { recursive: true });

const routeSets = [
  { role: "Buyer", state: "buyer-admin.json", routes: ["/buyer/home", "/buyer/create-bid", "/buyer/all-bids", "/buyer/bids/phase2-missing", "/buyer/vendors", "/buyer/vendors/create", "/buyer/team", "/buyer/team/create", "/buyer/budgets", "/buyer/budgets/create", "/buyer/purchase-orders", "/buyer/reports", "/buyer/help", "/buyer/settings", "/buyer/audit-logs", "/buyer/billing", "/buyer/iravya-procurement", "/buyer/iravya-procurement/create", "/buyer/iravya-procurement/requests/phase2-missing"] },
  { role: "Regular Vendor", state: "vendor.json", routes: ["/vendor/home", "/vendor/all-bids", "/vendor/bids/phase2-missing", "/vendor/negotiations", "/vendor/awarded", "/vendor/purchase-orders", "/vendor/purchase-orders/phase2-missing", "/vendor/profile", "/vendor/settings", "/vendor/reports", "/vendor/help"] },
  { role: "Platform Admin", state: "platform-admin.json", routes: ["/platform/home", "/platform/dashboard", "/platform/billing", "/platform/plans", "/platform/companies", "/platform/companies/new", "/platform/companies/phase2-missing", "/platform/admins", "/platform/audit-trail", "/platform/settings", "/platform/iravya-procurement", "/platform/iravya-procurement/vendors", "/platform/iravya-procurement/phase2-missing", "/platform/iravya-procurement/phase2-missing/pricing", "/platform/procurement-catalogs", "/platform/procurement-catalogs/new", "/platform/procurement-catalogs/phase2-missing", "/platform/procurement-catalogs/phase2-missing/categories/new", "/platform/procurement-catalogs/categories/phase2-missing", "/platform/procurement-catalogs/categories/phase2-missing/items/new"] },
  { role: "Iravya Vendor", state: null, routes: ["/vendor/home", "/vendor/profile", "/vendor/purchase-orders", "/vendor/awarded"] },
];

const browser = await chromium.launch({ channel: "chrome" });
const routeResults = [];
const controlResults = [];
const failures = [];
const consoleErrors = [];
const failedRequests = [];
const httpErrors = [];
const seenConsole = new Set();
const seenHttpErrors = new Set();
const destructive = /delete|remove|approve|issue|publish|save|submit|pay|subscribe|cancel|activate|deactivate|archive|reject|award|send invitation|create purchase order/i;
const observable = async (page) => ({
  url: page.url(),
  dialogs: await page.locator('[role="dialog"], .ant-modal:visible, .ant-drawer:visible').count().catch(() => 0),
  toast: await page.locator('.ant-message-notice, .ant-notification-notice, [role="alert"]').count().catch(() => 0),
  expanded: await page.locator('[aria-expanded="true"]').count().catch(() => 0),
  bodyText: (await page.locator("#root").innerText().catch(() => "")).slice(0, 2500),
});
async function closeTransientOverlays(page) {
  const modal = page.locator(".ant-modal:visible").last();
  if (await modal.count()) {
    const cancel = modal.getByRole("button", { name: "Cancel", exact: true }).last();
    if (await cancel.isVisible().catch(() => false)) await cancel.click({ timeout: 2_000 }).catch(() => {});
    if (await modal.isVisible().catch(() => false)) {
      await page.keyboard.press("Escape").catch(() => {});
      const close = modal.locator(".ant-modal-close").last();
      if (await close.isVisible().catch(() => false)) await close.click({ timeout: 2_000 }).catch(() => {});
    }
  }
  const drawer = page.locator(".ant-drawer:visible").last();
  if (await drawer.count()) {
    await page.keyboard.press("Escape").catch(() => {});
    if (await drawer.isVisible().catch(() => false)) await page.locator(".ant-drawer-mask:visible").last().click({ position: { x: 8, y: 8 }, timeout: 2_000 }).catch(() => {});
  }
}

try {
  const onlyRoleRoute = process.env.PHASE2_ONLY_ROLE_ROUTE;
  const activeRouteSets = [...routeSets]
    .map((group) => ({ ...group, routes: onlyRoleRoute ? group.routes.filter((route) => `${group.role}|${route}` === onlyRoleRoute) : group.routes }))
    .filter((group) => group.routes.length > 0)
    .sort((a, b) => (a.role === "Platform Admin" ? -1 : b.role === "Platform Admin" ? 1 : 0));
  if (onlyRoleRoute && activeRouteSets.length === 0) throw new Error(`Unknown PHASE2_ONLY_ROLE_ROUTE: ${onlyRoleRoute}`);
  for (const group of activeRouteSets) {
    const context = group.state
      ? await browser.newContext({ baseURL: runtime.frontendUrl, storageState: path.join(stateDirectory, group.state), viewport: { width: 1440, height: 1000 } })
      : await browser.newContext({ baseURL: runtime.frontendUrl, viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => {
      const key = `${group.role}:page:${error.message}`;
      if (!seenConsole.has(key)) { seenConsole.add(key); consoleErrors.push({ role: group.role, kind: "pageerror", message: error.message }); }
    });
    page.on("console", (message) => { if (message.type() === "error") {
      const key = `${group.role}:console:${message.text()}`;
      if (!seenConsole.has(key)) { seenConsole.add(key); consoleErrors.push({ role: group.role, kind: "console", message: message.text() }); }
    }});
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (url.pathname.startsWith("/api/") && response.status() >= 400) {
        const item = { role: group.role, route: new URL(page.url()).pathname, status: response.status(), method: response.request().method(), path: url.pathname };
        const key = JSON.stringify(item);
        if (!seenHttpErrors.has(key)) { seenHttpErrors.add(key); httpErrors.push(item); }
      }
    });
    page.on("requestfailed", (request) => failedRequests.push({ role: group.role, method: request.method(), url: new URL(request.url()).pathname, error: request.failure()?.errorText }));

    if (group.role === "Iravya Vendor") {
      const account = fixtures.iravyaVendor;
      const slug = fixtures.iravyaVendorOrganization?.slug ?? fixtures.organization.slug;
      await page.goto(`/auth/vendor-login/${encodeURIComponent(slug)}`);
      await page.locator('input[placeholder="Vendor Email Address"]').fill(account.email);
      await page.locator('input[placeholder="Password"]').fill(account.password);
      const login = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/auth/vendor/login");
      await page.getByRole("button", { name: "Sign In", exact: true }).click();
      const loginResponse = await login;
      expect(loginResponse.ok(), "synthetic Iravya Vendor authentication").toBeTruthy();
    }

    for (const route of group.routes) {
      const response = await page.goto(route, { waitUntil: "domcontentloaded" });
      await expect(page.locator("#root")).not.toBeEmpty({ timeout: 20_000 });
      const landedUrl = new URL(page.url());
      const expectedRoute = route === "/buyer/vendors/phase2-missing/edit" ? "/buyer/vendors" : route;
      const routeOk = response?.status() === 200 && landedUrl.pathname === expectedRoute && (await page.locator("#root").innerText()).trim().length > 4;
      const controls = await page.locator('button:visible, a[href]:visible, input:not([type="hidden"]):visible, select:visible, [role="button"]:visible, [role="menuitem"]:visible, [role="tab"]:visible, [role="checkbox"]:visible, [role="switch"]:visible').evaluateAll((elements) => elements.map((element, index) => {
        const name = (element.getAttribute("aria-label") || element.getAttribute("title") || element.innerText || element.getAttribute("placeholder") || element.getAttribute("name") || "").trim().replace(/\s+/g, " ").slice(0, 100);
        const href = element instanceof HTMLAnchorElement ? element.getAttribute("href") : null;
        const disabled = Boolean(element.disabled || element.getAttribute("aria-disabled") === "true");
        return { index, tag: element.tagName.toLowerCase(), role: element.getAttribute("role"), name, href, disabled };
      }));
      const entry = { role: group.role, route, status: routeOk ? "PASS" : "FAIL", httpStatus: response?.status() ?? null, landedPath: landedUrl.pathname, visibleEnabledControls: controls.filter((control) => !control.disabled).length, controls };
      routeResults.push(entry);
      process.stdout.write(`PHASE2_ROUTE ${group.role} ${route} ${routeOk ? "PASS" : "FAIL"} controls=${entry.visibleEnabledControls}\n`);
      if (!routeOk) {
        const screenshot = path.join(outputDirectory, `${group.role.toLowerCase().replaceAll(" ", "-")}-${route.replaceAll("/", "_") || "root"}-failure.png`);
        await page.screenshot({ path: screenshot, fullPage: true }).catch(() => {});
        failures.push({ role: group.role, route, reason: "Route did not render expected page", screenshot });
        continue;
      }

      // Exercise enabled non-mutating buttons. State-changing and financial
      // controls are inventoried and explicitly left untouched in this audit.
      const buttons = await page.locator("button:visible:not(:disabled)").evaluateAll((elements) => elements.map((element) =>
        (element.getAttribute("aria-label") || element.getAttribute("title") || element.innerText || "").trim().replace(/\s+/g, " ").slice(0, 100)));
      const seenButtonNames = new Map();
      for (const button of buttons) {
        const name = button || "(unnamed)";
        const duplicateIndex = seenButtonNames.get(name) ?? 0;
        seenButtonNames.set(name, duplicateIndex + 1);
        const status = destructive.test(name) ? "BLOCKED_STATE_CHANGE" : "PENDING";
        const control = { role: group.role, route, type: "button", name, status };
        if (status === "BLOCKED_STATE_CHANGE") { control.reason = "State-changing action left for feature-specific guarded workflow"; controlResults.push(control); continue; }
        let before;
        try {
          const findButton = async () => {
            const names = await page.locator("button:visible:not(:disabled)").evaluateAll((elements) => elements.map((element) =>
              (element.getAttribute("aria-label") || element.getAttribute("title") || element.innerText || "").trim().replace(/\s+/g, " ").slice(0, 100) || "(unnamed)"));
            let matches = names.map((value, index) => value === name ? index : -1).filter((index) => index >= 0);
            if (matches.length <= duplicateIndex) {
              await page.goto(route, { waitUntil: "domcontentloaded" });
              await expect(page.locator("#root")).not.toBeEmpty({ timeout: 20_000 });
              const refreshedNames = await page.locator("button:visible:not(:disabled)").evaluateAll((elements) => elements.map((element) =>
                (element.getAttribute("aria-label") || element.getAttribute("title") || element.innerText || "").trim().replace(/\s+/g, " ").slice(0, 100) || "(unnamed)"));
              matches = refreshedNames.map((value, index) => value === name ? index : -1).filter((index) => index >= 0);
            }
            if (matches.length <= duplicateIndex) throw new Error(`Visible button no longer exists: ${name}`);
            return page.locator("button:visible:not(:disabled)").nth(matches[duplicateIndex]);
          };
          const locator = await findButton();
          const downloadPromise = /export|download/i.test(name)
            ? page.waitForEvent("download", { timeout: 1_000 }).catch(() => null)
            : null;
          before = await observable(page);
          await locator.click({ timeout: 3_000 });
          const after = await observable(page);
          const download = downloadPromise ? await downloadPromise : null;
          if (download) {
            const downloadPath = path.join(outputDirectory, `${group.role.toLowerCase().replaceAll(" ", "-")}-download-${controlResults.length}.bin`);
            await download.saveAs(downloadPath);
            control.downloadPath = downloadPath;
          }
          const changed = before.url !== after.url || before.dialogs !== after.dialogs || before.toast !== after.toast || before.expanded !== after.expanded || before.bodyText !== after.bodyText || Boolean(download);
          control.status = changed ? "PASS_CLICK_RESPONSE" : "NO_OBSERVABLE_RESPONSE";
          control.response = { urlChanged: before.url !== after.url, dialogsChanged: before.dialogs !== after.dialogs, toastChanged: before.toast !== after.toast, expandedChanged: before.expanded !== after.expanded, contentChanged: before.bodyText !== after.bodyText, download: Boolean(download) };
          await closeTransientOverlays(page);
          if (new URL(page.url()).pathname !== route) await page.goto(route, { waitUntil: "domcontentloaded" });
        } catch (error) {
          const afterFailure = await observable(page);
          if (before && afterFailure.dialogs > before.dialogs) {
            control.status = "PASS_CLICK_RESPONSE";
            control.reason = "Click opened a transient dialog/drawer before the locator detached";
            await closeTransientOverlays(page);
          } else {
          control.status = String(error.message).includes("Visible button no longer exists") ? "BLOCKED_DEPENDENT_CONTROL" : "FAIL_INTERACTION";
          control.reason = String(error.message).slice(0, 180);
          if (control.status === "FAIL_INTERACTION") {
            const screenshot = path.join(outputDirectory, `${group.role.toLowerCase().replaceAll(" ", "-")}-${route.replaceAll("/", "_")}-button-${controlResults.length}-failure.png`);
            await page.screenshot({ path: screenshot, fullPage: true }).catch(() => {});
            control.screenshot = screenshot;
            failures.push({ role: group.role, route, control: name, reason: control.reason, screenshot });
          }
          }
        }
        controlResults.push(control);
      }

      // Exercise actual search textboxes with reversible input and verify they
      // accept/filter the synthetic query without submitting any record.
      const searchCount = await page.locator('input[placeholder*="Search" i], input[aria-label*="Search" i]').count();
      for (let i = 0; i < searchCount; i += 1) {
        const search = page.locator('input[placeholder*="Search" i], input[aria-label*="Search" i]').nth(i);
        if (!(await search.isVisible().catch(() => false)) || !(await search.isEnabled().catch(() => false))) continue;
        try {
          await search.fill("phase2-no-match");
          await search.press("Enter").catch(() => {});
          await search.fill("");
          controlResults.push({ role: group.role, route, type: "search", name: await search.getAttribute("placeholder"), status: "PASS_INPUT_AND_CLEAR" });
        } catch (error) {
          controlResults.push({ role: group.role, route, type: "search", status: "FAIL_INTERACTION", reason: String(error.message).slice(0, 180) });
        }
      }
    }
    await context.close();
  }
} finally { await browser.close(); }

const report = {
  generatedAt: new Date().toISOString(),
  environment: { apiUrl: runtime.apiUrl, frontendUrl: runtime.frontendUrl, database: runtime.database, billing: runtime.billing },
  routeCount: routeResults.length,
  controlCounts: {
    discovered: routeResults.reduce((sum, route) => sum + route.controls.length, 0),
    exercised: controlResults.filter((result) => result.status.startsWith("PASS") || result.status === "NO_OBSERVABLE_RESPONSE" || result.status === "FAIL_INTERACTION").length,
    passed: controlResults.filter((result) => result.status.startsWith("PASS")).length,
    failed: controlResults.filter((result) => result.status.startsWith("FAIL")).length,
    blocked: controlResults.filter((result) => result.status.startsWith("BLOCKED")).length,
    unverified: controlResults.filter((result) => result.status === "NO_OBSERVABLE_RESPONSE").length,
    skipped: 0,
  },
  routeResults, controlResults, failures, consoleErrors, failedRequests, httpErrors,
};
await writeFile(path.join(outputDirectory, "route-action-inventory.json"), JSON.stringify(report, null, 2));
process.stdout.write(`PHASE2_UI_ACTION_AUDIT ${JSON.stringify({ outputDirectory, routes: report.routeCount, controlsDiscovered: report.controlCounts.discovered, actionsExercised: report.controlCounts.exercised, actionPass: report.controlCounts.passed, actionFail: report.controlCounts.failed, actionBlocked: report.controlCounts.blocked, actionUnverified: report.controlCounts.unverified, uniqueConsoleErrors: consoleErrors.length, failedRequests: failedRequests.length, apiErrors: httpErrors.length })}\n`);
if (failures.length || controlResults.some((result) => result.status.startsWith("FAIL"))) process.exitCode = 1;
