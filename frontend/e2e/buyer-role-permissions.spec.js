import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const apiBase = `${process.env.BIDMI_E2E_BACKEND_URL?.replace(/\/$/, "")}/api/v1`;
const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));

async function login(page, account) {
  await page.goto(`/auth/buyer-login/${fixtures.organization.slug}`);
  await page.getByPlaceholder("Email Address").fill(account.email);
  await page.getByPlaceholder("Password").fill(account.password);
  const responsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/v1/auth/buyer/login") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: /sign in/i }).click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  await expect(page).toHaveURL(/\/buyer\/home/);
  const token = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
  expect(token).toBeTruthy();
  return token;
}

async function request(page, token, method, route, body) {
  return page.request.fetch(`${apiBase}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    ...(body !== undefined ? { data: body } : {}),
  });
}

test("Admin Team UI and API reject Viewer assignment without creating a user", async ({ page }) => {
  test.setTimeout(90_000);
  const pageErrors = [];
  const serverErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => { if (response.status() >= 500) serverErrors.push(`${response.status()} ${new URL(response.url()).pathname}`); });

  const adminToken = await login(page, fixtures.buyer);
  await page.goto("/buyer/team/create");
  await expect(page.getByRole("heading", { name: "Add team member" })).toBeVisible();
  const roleSelect = page.getByRole("combobox", { name: "Role" });
  await roleSelect.click();
  const visibleRoleOptions = page.locator(".ant-select-item-option:visible");
  await expect(visibleRoleOptions.filter({ hasText: /^Admin$/ })).toBeVisible();
  await expect(visibleRoleOptions.filter({ hasText: /^Procurement Officer$/ })).toBeVisible();
  await expect(visibleRoleOptions.filter({ hasText: /^Viewer$/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  const viewerEmail = `qa-viewer-assignment-${Date.now()}@example.invalid`;
  const createViewer = await request(page, adminToken, "POST", "/auth/buyer-team", {
    name: "Synthetic Viewer Assignment Rejection",
    email: viewerEmail,
    buyerPermission: "VIEWER",
  });
  expect(createViewer.status(), await createViewer.text()).toBe(400);
  const team = await request(page, adminToken, "GET", "/auth/buyer-team");
  expect(team.status()).toBe(200);
  expect(await team.text()).not.toContain(viewerEmail);

  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page).toHaveURL(/\/buyer\/team$/);
  expect(pageErrors).toEqual([]);
  expect(serverErrors).toEqual([]);
});

test("Staff can read and work within its role; Viewer is read-only and both are blocked from admin-only areas", async ({ browser }) => {
  test.setTimeout(150_000);
  const cases = [
    { label: "Staff", account: fixtures.buyerStaff, canCreate: true },
    { label: "Viewer", account: fixtures.buyerViewer, canCreate: false },
  ];

  for (const roleCase of cases) {
    const page = await browser.newPage();
    const pageErrors = [];
    const serverErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("response", (response) => { if (response.status() >= 500) serverErrors.push(`${response.status()} ${new URL(response.url()).pathname}`); });
    try {
      const token = await login(page, roleCase.account);
      await page.goto("/buyer/team");
      await expect(page).toHaveURL(/\/buyer\/home$/);

      const team = await request(page, token, "GET", "/auth/buyer-team");
      expect(team.status(), `${roleCase.label} GET buyer team`).toBe(403);
      const audit = await request(page, token, "GET", "/bid/audit-logs?limit=10&offset=0");
      expect(audit.status(), `${roleCase.label} GET organization audit`).toBe(403);

      for (const route of [
        "/bid/rfqs?limit=5",
        "/bid/vendors?limit=5",
        "/bid/budgets",
        "/bid/purchase-orders?limit=5",
        "/bid/reports/buyer?fromDate=2026-01-01&toDate=2026-12-31",
      ]) {
        const response = await request(page, token, "GET", route);
        expect(response.status(), `${roleCase.label} GET ${route}`).toBe(200);
      }

      const createRfq = await request(page, token, "POST", "/bid/rfqs", {});
      expect(createRfq.status(), `${roleCase.label} POST /bid/rfqs`).toBe(roleCase.canCreate ? 400 : 403);
      const award = await request(page, token, "POST", "/bid/rfqs/00000000-0000-0000-0000-000000000000/award", {});
      expect(award.status(), `${roleCase.label} POST RFQ award`).toBe(403);
      const createLegacyPo = await request(page, token, "POST", "/bid/purchase-orders/legacy", {});
      expect(createLegacyPo.status(), `${roleCase.label} POST legacy PO`).toBe(403);
      const updateSettings = await request(page, token, "PATCH", "/bid/options/po-branding", {});
      expect(updateSettings.status(), `${roleCase.label} PATCH organization settings`).toBe(403);
      const createBudget = await request(page, token, "POST", "/bid/budgets", {});
      expect(createBudget.status(), `${roleCase.label} POST budget`).toBe(roleCase.canCreate ? 400 : 403);
      const createRequest = await request(page, token, "POST", "/bid/iravya-procurement/requests", {});
      expect(createRequest.status(), `${roleCase.label} POST Iravya request`).toBe(roleCase.canCreate ? 400 : 403);

      if (!roleCase.canCreate) {
        await page.goto("/buyer/create-bid");
        await expect(page.getByRole("heading", { name: "Create Bid" })).toBeVisible();
        await expect(page.getByText("You do not have permission to create RFQs", { exact: true })).toBeVisible();
        await expect(page.getByRole("button", { name: "Create RFQ", exact: true })).toHaveCount(0);
      }

      expect(pageErrors, `${roleCase.label} uncaught browser exceptions`).toEqual([]);
      expect(serverErrors, `${roleCase.label} browser/API 5xx responses`).toEqual([]);
    } finally {
      await page.close();
    }
  }
});

test("Admin can validate, invite, edit, export, resend, and remove a synthetic team member", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const pageErrors = [];
  const serverErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 500) serverErrors.push(`${response.status()} ${new URL(response.url()).pathname}`);
  });

  const adminToken = await login(page, fixtures.buyer);
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const email = `qa-team-${suffix}@example.invalid`;
  const canceledEmail = `qa-team-canceled-${suffix}@example.invalid`;
  const initialName = `QA Team ${suffix}`;
  const editedName = `QA Team Edited ${suffix}`;

  await page.goto("/buyer/team/create");
  await page.getByRole("button", { name: "Send invite", exact: true }).click();
  await expect(page.getByText("Name is required", { exact: true })).toBeVisible();
  await expect(page.getByText("Email is required", { exact: true })).toBeVisible();
  await expect(page.getByText("Select a role", { exact: true })).toBeVisible();

  await page.getByPlaceholder("Full name").fill("Canceled Team Draft");
  await page.getByPlaceholder("name@company.com").fill(canceledEmail);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page).toHaveURL(/\/buyer\/team$/);
  const beforeCreate = await request(page, adminToken, "GET", "/auth/buyer-team");
  expect(beforeCreate.status()).toBe(200);
  expect(await beforeCreate.text()).not.toContain(canceledEmail);

  await page.goto("/buyer/team/create");
  await page.getByPlaceholder("Full name").fill(initialName);
  await page.getByPlaceholder("name@company.com").fill(email);
  await page.getByRole("combobox", { name: "Role" }).click();
  await page.locator(".ant-select-item-option:visible").filter({ hasText: /^Procurement Officer$/ }).click();
  const createResponsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/buyer-team"),
  );
  await page.getByRole("button", { name: "Send invite", exact: true }).click();
  const createResponse = await createResponsePromise;
  expect(createResponse.status()).toBe(201);
  await expect(page).toHaveURL(/\/buyer\/team$/);
  const memberRow = page.getByRole("row").filter({ hasText: email });
  await expect(memberRow).toBeVisible();

  const duplicate = await request(page, adminToken, "POST", "/auth/buyer-team", {
    name: "Duplicate Synthetic Team Member",
    email,
    buyerPermission: "PROCUREMENT_STAFF",
  });
  expect(duplicate.status()).toBe(409);

  const downloadResponsePromise = page.waitForResponse((response) =>
    response.request().method() === "GET" && new URL(response.url()).pathname.endsWith("/api/v1/auth/buyer-team/export"),
  );
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: /Export Excel/ }).click();
  const [downloadResponse, download] = await Promise.all([downloadResponsePromise, downloadPromise]);
  expect(downloadResponse.status()).toBe(200);
  expect(download.suggestedFilename()).toMatch(/^bidmi-buyer-team-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const exportPath = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(exportPath);
  const exportBytes = await readFile(exportPath);
  expect(exportBytes.subarray(0, 2).toString()).toBe("PK");
  expect(exportBytes.length).toBeGreaterThan(500);

  await memberRow.getByRole("button", { name: /View/ }).click();
  await expect(page).toHaveURL(/\/buyer\/team\/[0-9a-f-]+$/i);
  const memberId = page.url().split("/").at(-1);
  await expect(page.getByRole("heading", { name: initialName })).toBeVisible();
  await page.getByRole("button", { name: /Edit/ }).click();
  await page.getByPlaceholder("Full name").fill(editedName);
  await page.getByRole("combobox", { name: "Role" }).click();
  await page.locator(".ant-select-item-option:visible").filter({ hasText: /^Admin$/ }).click();
  const promoteResponsePromise = page.waitForResponse((response) =>
    response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith(`/api/v1/auth/buyer-team/${memberId}`),
  );
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  const promoteResponse = await promoteResponsePromise;
  expect(promoteResponse.status()).toBe(200);
  await expect(page.getByRole("heading", { name: editedName })).toBeVisible();
  await expect(page.getByText("Admin", { exact: true }).first()).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: editedName })).toBeVisible();
  await page.getByRole("button", { name: /Edit/ }).click();
  await page.getByRole("combobox", { name: "Role" }).click();
  await page.locator(".ant-select-item-option:visible").filter({ hasText: /^Procurement Officer$/ }).click();
  const editResponsePromise = page.waitForResponse((response) =>
    response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith(`/api/v1/auth/buyer-team/${memberId}`),
  );
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  expect((await editResponsePromise).status()).toBe(200);
  await expect(page.getByRole("heading", { name: editedName })).toBeVisible();
  await expect(page.getByText("Procurement Officer", { exact: true }).first()).toBeVisible();

  await page.getByRole("button", { name: /(?:re)?send invite/i }).click();
  const invitePrompt = page.locator(".ant-popconfirm:visible");
  await expect(invitePrompt).toContainText("Send invite email?");
  const inviteResponsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/api/v1/auth/buyer-team/${memberId}/reset-password`),
  );
  await invitePrompt.getByRole("button", { name: "Send", exact: true }).click();
  expect((await inviteResponsePromise).status()).toBe(200);

  await page.getByRole("button", { name: /Remove/ }).click();
  let confirmDialog = page.locator(".ant-modal-confirm:visible");
  await expect(confirmDialog).toContainText("Remove team member?");
  await confirmDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("heading", { name: editedName })).toBeVisible();

  await page.getByRole("button", { name: /Remove/ }).click();
  confirmDialog = page.locator(".ant-modal-confirm:visible");
  const deactivateResponsePromise = page.waitForResponse((response) =>
    response.request().method() === "DELETE" && new URL(response.url()).pathname.endsWith(`/api/v1/auth/buyer-team/${memberId}`),
  );
  await confirmDialog.getByRole("button", { name: "Remove", exact: true }).click();
  expect((await deactivateResponsePromise).status()).toBe(200);
  await expect(page).toHaveURL(/\/buyer\/team$/);
  await expect(page.getByRole("row").filter({ hasText: email })).toHaveCount(0);
  const secondDelete = await request(page, adminToken, "DELETE", `/auth/buyer-team/${memberId}`);
  expect(secondDelete.status()).toBe(400);
  expect(pageErrors).toEqual([]);
  expect(serverErrors).toEqual([]);
});
