import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const backendBase = process.env.BIDMI_E2E_BACKEND_URL?.replace(/\/$/, "");
const apiBase = `${backendBase}/api/v1`;
const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));

async function getToken(page) {
  await page.goto("/platform/home");
  return page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
}

test("Platform Admin creates a shared industry catalog, category, and selectable item", async ({ browser }) => {
  test.setTimeout(120_000);
  const state = process.env.PLAYWRIGHT_BILLING_PLATFORM_STATE;
  test.skip(!state || !backendBase, "Requires the guarded disposable Platform Admin state");
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, storageState: state });
  const page = await context.newPage();
  try {
    const token = await getToken(page);
    expect(token).toBeTruthy();
    const headers = { Authorization: `Bearer ${token}` };
    const stamp = Date.now();
    const catalogName = `Synthetic QA Industry ${stamp}`;
    const categoryName = `Synthetic QA Category ${stamp}`;
    const itemName = `Synthetic QA Item ${stamp}`;

    await page.goto("/platform/procurement-catalogs");
    await expect(page.getByRole("heading", { name: "Procurement Catalogs" })).toBeVisible();
    await page.getByRole("button", { name: "Add industry catalog" }).click();
    await expect(page.getByRole("heading", { name: "Add industry catalog" })).toBeVisible();
    await page.getByLabel("Industry name").fill(catalogName);
    const catalogResponsePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/platform/iravya-procurement/catalogs"),
    );
    await page.getByRole("button", { name: "Create catalog" }).click();
    const catalogResponse = await catalogResponsePromise;
    expect(catalogResponse.status()).toBe(201);
    const catalogPayload = (await catalogResponse.json()).data;
    const catalogId = catalogPayload.id;
    expect(catalogId).toBeTruthy();
    await expect(page).toHaveURL(new RegExp(`/platform/procurement-catalogs/${catalogId}$`));
    await expect(page.getByRole("heading", { name: catalogName })).toBeVisible();

    await page.getByRole("button", { name: "Add category" }).click();
    await expect(page.getByRole("heading", { name: "Add category" })).toBeVisible();
    await page.getByLabel("Category name").fill(categoryName);
    const categoryResponsePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/platform/iravya-procurement/catalogs/${catalogId}/categories`),
    );
    await page.getByRole("button", { name: "Create category" }).click();
    const categoryResponse = await categoryResponsePromise;
    expect(categoryResponse.status()).toBe(201);
    const categoryId = (await categoryResponse.json()).data.id;
    expect(categoryId).toBeTruthy();
    await expect(page.getByRole("button", { name: categoryName, exact: true })).toBeVisible();
    await page.getByRole("button", { name: categoryName, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/platform/procurement-catalogs/categories/${categoryId}$`));
    await expect(page.getByRole("heading", { name: categoryName })).toBeVisible();

    await page.getByRole("button", { name: "Add item" }).click();
    await expect(page.getByRole("heading", { name: "Add catalog item" })).toBeVisible();
    await page.getByLabel("Item name").fill(itemName);
    const itemResponsePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/platform/iravya-procurement/catalog-categories/${categoryId}/items`),
    );
    const addItemSubmit = page.locator("form button[type='submit']");
    await expect(addItemSubmit).toBeEnabled();
    await addItemSubmit.click();
    const itemResponse = await itemResponsePromise;
    expect(itemResponse.status()).toBe(201);
    expect((await itemResponse.json()).data.id).toBeTruthy();
    await expect(page.getByRole("heading", { name: categoryName })).toBeVisible();
    await expect(page.getByText(itemName, { exact: true })).toBeVisible();

    const persisted = await page.request.get(`${apiBase}/platform/iravya-procurement/catalogs/${catalogId}`, { headers });
    expect(persisted.status()).toBe(200);
    const savedCatalog = (await persisted.json()).data;
    expect(savedCatalog.name).toBe(catalogName);
    expect(savedCatalog.categories).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: categoryId,
        name: categoryName,
      }),
    ]));
    const persistedCategory = await page.request.get(`${apiBase}/platform/iravya-procurement/catalog-categories/${categoryId}?page=1&limit=25`, { headers });
    expect(persistedCategory.status()).toBe(200);
    expect((await persistedCategory.json()).data.items).toEqual(expect.arrayContaining([expect.objectContaining({ name: itemName })]));
  } finally {
    await context.close();
  }
});

test("Platform Admin can inspect companies, protect its own admin account, read audit, and validate password settings", async ({ browser }) => {
  test.setTimeout(90_000);
  const state = process.env.PLAYWRIGHT_BILLING_PLATFORM_STATE;
  test.skip(!state || !backendBase, "Requires the guarded disposable Platform Admin state");
  const organization = fixtures.phase19ProcurementRuns?.[0]?.organization
    ?? fixtures.phase18Procurement?.organization
    ?? fixtures.organization;
  expect(organization?.id).toBeTruthy();
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, storageState: state });
  const page = await context.newPage();
  try {
    const token = await getToken(page);
    expect(token).toBeTruthy();
    const headers = { Authorization: `Bearer ${token}` };
    const currentEmail = await page.evaluate(() => {
      const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
      return JSON.parse(root.auth || "{}").user?.email;
    });
    expect(currentEmail).toBeTruthy();

    const companyResponsePromise = page.waitForResponse((response) =>
      response.request().method() === "GET" && new URL(response.url()).pathname.endsWith("/platform/organizations"),
    );
    await page.goto("/platform/companies");
    await expect(page.getByRole("heading", { name: "Company Management" })).toBeVisible();
    expect((await companyResponsePromise).status()).toBe(200);
    const companySearch = page.getByPlaceholder("Search by organization name or ID");
    await companySearch.fill(organization.name);
    const companyRow = page.getByRole("row").filter({ hasText: organization.name }).first();
    await expect(companyRow).toBeVisible();
    await companyRow.click();
    await expect(page).toHaveURL(new RegExp(`/platform/companies/${organization.id}$`));
    await expect(page.getByRole("heading", { name: organization.name })).toBeVisible();

    const operatorsResponse = await page.request.get(`${apiBase}/platform/operators`, { headers });
    expect(operatorsResponse.status()).toBe(200);
    const operatorsPayload = (await operatorsResponse.json()).data;
    expect(operatorsPayload).toEqual(expect.arrayContaining([expect.objectContaining({ email: currentEmail, isActive: true })]));
    await page.goto("/platform/admins");
    await expect(page.getByRole("heading", { name: "Admins" })).toBeVisible();
    const selfRow = page.getByRole("row").filter({ hasText: currentEmail });
    await expect(selfRow).toBeVisible();
    await expect(selfRow.getByRole("switch")).toBeDisabled();

    const auditResponse = await page.request.get(`${apiBase}/platform/audit?page=1&limit=20`, { headers });
    expect(auditResponse.status()).toBe(200);
    const auditPayload = (await auditResponse.json()).data;
    expect(Array.isArray(auditPayload.data ?? auditPayload.items ?? auditPayload)).toBe(true);
    await page.goto("/platform/audit-trail");
    await expect(page.getByRole("heading", { name: "Audit Trail" })).toBeVisible();
    await expect(page.getByPlaceholder("Search actor, org, entity, action…")).toBeVisible();
    await expect(page.getByPlaceholder("Filter by action…")).toBeVisible();

    await page.goto("/platform/settings?tab=password");
    await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(page.getByLabel("Current Password")).toBeVisible();
    await page.getByLabel("New Password").fill("Synthetic-New-Password-123!");
    await page.getByLabel("Confirm Password").fill("Synthetic-Different-Password-123!");
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(page.getByText("Passwords do not match", { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test("Platform Audit CSV includes event time and actor details", async ({ browser }, info) => {
  test.setTimeout(120_000);
  const state = process.env.PLAYWRIGHT_BILLING_PLATFORM_STATE;
  test.skip(!state || !backendBase, "Requires the guarded disposable Platform Admin state");
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, storageState: state });
  const page = await context.newPage();
  try {
    const token = await getToken(page);
    expect(token).toBeTruthy();
    const headers = { Authorization: `Bearer ${token}` };
    const currentEmail = await page.evaluate(() => {
      const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
      return JSON.parse(root.auth || "{}").user?.email;
    });
    const catalogName = `Synthetic audit export ${Date.now()}`;
    const createResponse = await page.request.post(`${apiBase}/platform/iravya-procurement/catalogs`, {
      headers,
      data: { name: catalogName },
    });
    expect(createResponse.status(), await createResponse.text()).toBe(201);
    const created = (await createResponse.json()).data;
    expect(created.id).toBeTruthy();

    const auditResponse = await page.request.get(`${apiBase}/platform/audit?page=1&limit=100`, { headers });
    expect(auditResponse.status()).toBe(200);
    const auditPayload = (await auditResponse.json()).data;
    const auditRows = auditPayload.data ?? auditPayload.items ?? auditPayload;
    const catalogEvent = auditRows.find((row) => row.entityId === created.id);
    expect(catalogEvent).toMatchObject({
      action: "PlatformConfig.Updated",
      actor: expect.objectContaining({ email: currentEmail }),
    });
    expect(catalogEvent.occurredAt).toBeTruthy();

    await page.goto("/platform/audit-trail");
    await expect(page.getByRole("heading", { name: "Audit Trail" })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: catalogName })).toBeVisible();
    await page.getByRole("button", { name: "Export" }).click();
    const popover = page.locator(".ant-popover:visible");
    await expect(popover.getByText("Export audit trail", { exact: true })).toBeVisible();
    await popover.getByRole("combobox").click();
    await page.locator(".ant-select-item-option:visible").filter({ hasText: "CSV" }).click();
    const downloadPromise = page.waitForEvent("download");
    await popover.getByRole("button", { name: /Download/ }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.csv$/i);
    const outputPath = info.outputPath(download.suggestedFilename());
    await download.saveAs(outputPath);
    const csv = await readFile(outputPath, "utf8");
    expect(csv).toContain("When,Action,Description,Actor,Organization,Entity,IP");
    expect(csv).toContain(catalogEvent.action);
    expect(csv).toContain(catalogEvent.occurredAt);
    expect(csv).toContain(currentEmail);
  } finally {
    await context.close();
  }
});

test("Platform Admin provisions, edits, suspends, and restores a synthetic company", async ({ browser }) => {
  test.setTimeout(150_000);
  const state = process.env.PLAYWRIGHT_BILLING_PLATFORM_STATE;
  test.skip(!state || !backendBase, "Requires the guarded disposable Platform Admin state");
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, storageState: state });
  const page = await context.newPage();
  try {
    const token = await getToken(page);
    expect(token).toBeTruthy();
    const headers = { Authorization: `Bearer ${token}` };
    const stamp = Date.now();
    const initialName = `Synthetic Platform QA Company ${stamp}`;
    const updatedName = `${initialName} Updated`;
    const adminEmail = `platform-company-admin-${stamp}@example.invalid`;

    await page.goto("/platform/companies");
    await expect(page.getByRole("heading", { name: "Company Management" })).toBeVisible();
    await page.getByRole("button", { name: "Add Company" }).click();
    await expect(page.getByRole("heading", { name: "New Company" })).toBeVisible();
    await page.getByLabel("Organization name").fill(initialName);
    const planSelect = page.getByRole("combobox", { name: "Plan and billing price" });
    await planSelect.click();
    const planOption = page.locator(".ant-select-item-option:visible").first();
    await expect(planOption).toBeVisible();
    await planOption.click();
    await page.getByLabel("Plan assignment reason").fill("Synthetic isolated Platform Admin provisioning test.");
    await page.getByLabel("Admin name").fill("Synthetic Platform Company Admin");
    await page.getByLabel("Admin email").fill(adminEmail);
    await page.getByLabel("Admin phone").fill("9876543210");
    await page.getByLabel("Admin password").fill("Synthetic-Platform-Admin-2026!");
    const createResponsePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/platform/organizations"),
    );
    await page.getByRole("button", { name: "Create Organization", exact: true }).click();
    const createResponse = await createResponsePromise;
    const createdPayload = await createResponse.json();
    expect(createResponse.status(), JSON.stringify(createdPayload)).toBe(201);
    const createdOrganization = createdPayload.data;
    expect(createdOrganization.id).toBeTruthy();
    expect(createdOrganization.name).toBe(initialName);

    const readOrganization = async () => {
      const response = await page.request.get(`${apiBase}/platform/organizations/${createdOrganization.id}`, { headers });
      expect(response.status()).toBe(200);
      return (await response.json()).data;
    };
    const provisioned = await readOrganization();
    expect(provisioned.users).toEqual(expect.arrayContaining([expect.objectContaining({ email: adminEmail, isActive: true })]));

    await page.goto(`/platform/companies/${createdOrganization.id}`);
    await expect(page.getByRole("heading", { name: initialName })).toBeVisible();
    await page.getByRole("button", { name: "Edit subscription" }).click();
    const editDialog = page.getByRole("dialog").filter({ hasText: "Edit subscription" });
    await expect(editDialog).toBeVisible();
    await editDialog.getByLabel("Organization name").fill(updatedName);
    const updateResponsePromise = page.waitForResponse((response) =>
      response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith(`/platform/organizations/${createdOrganization.id}`),
    );
    await editDialog.getByRole("button", { name: "Save changes" }).click();
    const updateResponse = await updateResponsePromise;
    expect(updateResponse.status(), await updateResponse.text()).toBe(200);
    expect((await readOrganization()).name).toBe(updatedName);

    await page.getByRole("button", { name: /Suspend/ }).click();
    const suspendDialog = page.getByRole("dialog").filter({ hasText: `Suspend ${updatedName}?` });
    await expect(suspendDialog).toBeVisible();
    const suspendResponsePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/platform/organizations/${createdOrganization.id}/suspend`),
    );
    await suspendDialog.getByRole("button", { name: /Suspend/ }).click();
    const suspendResponse = await suspendResponsePromise;
    expect(suspendResponse.status(), await suspendResponse.text()).toBe(200);
    expect((await readOrganization()).status).toBe("SUSPENDED");
    await page.reload();
    await expect(page.getByRole("button", { name: /Unlock/ })).toBeVisible();

    await page.getByRole("button", { name: /Unlock/ }).click();
    const unlockDialog = page.getByRole("dialog").filter({ hasText: `Unlock ${updatedName}?` });
    await expect(unlockDialog).toBeVisible();
    const unlockResponsePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/platform/organizations/${createdOrganization.id}/activate`),
    );
    await unlockDialog.getByRole("button", { name: /Unlock/ }).click();
    const unlockResponse = await unlockResponsePromise;
    expect(unlockResponse.status(), await unlockResponse.text()).toBe(200);
    expect((await readOrganization()).status).toBe("ACTIVE");
  } finally {
    await context.close();
  }
});

test("Platform Admin can provision and deactivate another Platform Admin", async ({ browser }) => {
  test.setTimeout(120_000);
  const state = process.env.PLAYWRIGHT_BILLING_PLATFORM_STATE;
  test.skip(!state || !backendBase, "Requires the guarded disposable Platform Admin state");
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, storageState: state });
  const page = await context.newPage();
  try {
    const token = await getToken(page);
    expect(token).toBeTruthy();
    const headers = { Authorization: `Bearer ${token}` };
    const stamp = Date.now();
    const email = `synthetic-platform-operator-${stamp}@example.invalid`;

    await page.goto("/platform/admins");
    await expect(page.getByRole("heading", { name: "Admins" })).toBeVisible();
    await page.getByRole("button", { name: "Add Admin" }).click();
    const createDialog = page.getByRole("dialog").filter({ hasText: "New platform admin" });
    await expect(createDialog).toBeVisible();
    await createDialog.getByLabel("Name").fill("Synthetic Platform Operator");
    await createDialog.getByLabel("Email").fill(email);
    await createDialog.getByLabel("Phone").fill("9876543210");
    await createDialog.getByLabel("Password").fill("Synthetic-Operator-2026!");
    const createResponsePromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/platform/operators"),
    );
    await createDialog.getByRole("button", { name: "OK", exact: true }).click();
    const createResponse = await createResponsePromise;
    const createdPayload = (await createResponse.json()).data;
    expect(createResponse.status()).toBe(201);
    expect(createdPayload).toMatchObject({ email, isActive: true });
    const operatorId = createdPayload.id;
    expect(operatorId).toBeTruthy();

    const operatorRow = page.getByRole("row").filter({ hasText: email });
    await expect(operatorRow).toBeVisible();
    const operatorSwitch = operatorRow.getByRole("switch");
    await expect(operatorSwitch).toBeChecked();
    const toggleOffResponsePromise = page.waitForResponse((response) =>
      response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith(`/platform/operators/${operatorId}/toggle`),
    );
    await operatorSwitch.click();
    const toggleOffResponse = await toggleOffResponsePromise;
    expect(toggleOffResponse.status()).toBe(200);
    await expect(operatorSwitch).not.toBeChecked();
    const listResponse = await page.request.get(`${apiBase}/platform/operators`, { headers });
    expect(listResponse.status()).toBe(200);
    const operators = (await listResponse.json()).data;
    expect(operators).toEqual(expect.arrayContaining([expect.objectContaining({ id: operatorId, email, isActive: false })]));
  } finally {
    await context.close();
  }
});
