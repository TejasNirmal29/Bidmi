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
  let staffVendorId;
  let staffVendorUpdate;
  let staffRfqId;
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

      const reportExport = await request(page, token, "GET", "/bid/reports/buyer/export?fromDate=2026-01-01&toDate=2026-12-31");
      expect(reportExport.status(), `${roleCase.label} GET buyer report export`).toBe(roleCase.canCreate ? 200 : 403);
      await page.goto("/buyer/reports");
      await expect(page.getByRole("heading", { name: "Procurement Reporting & Analytics" })).toBeVisible();
      if (roleCase.canCreate) {
        await expect(page.getByRole("button", { name: /Export/ }).first()).toBeVisible();
      } else {
        await expect(page.getByRole("button", { name: /Export/ })).toHaveCount(0);
      }

      await page.goto("/buyer/settings?tab=organization");
      await expect(page.getByRole("tab", { name: /Profile/ })).toHaveAttribute("aria-selected", "true");
      await expect(page.getByRole("tab", { name: /Organization/ })).toHaveCount(0);
      await expect(page.getByRole("tab", { name: /Plan & usage/ })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Save organization" })).toHaveCount(0);
      await expect(page.getByRole("tab", { name: /Purchase orders/ })).toHaveCount(0);
      await expect(page.getByRole("switch", { name: "Allow administrator self-approval" })).toHaveCount(0);

      const createRfq = await request(page, token, "POST", "/bid/rfqs", {});
      expect(createRfq.status(), `${roleCase.label} POST /bid/rfqs`).toBe(roleCase.canCreate ? 400 : 403);
      const award = await request(page, token, "POST", "/bid/rfqs/00000000-0000-0000-0000-000000000000/award", {});
      expect(award.status(), `${roleCase.label} POST RFQ award`).toBe(403);
      const createLegacyPo = await request(page, token, "POST", "/bid/purchase-orders/legacy", {});
      expect(createLegacyPo.status(), `${roleCase.label} POST legacy PO`).toBe(403);
      const updateSettings = await request(page, token, "PATCH", "/bid/options/po-branding", {});
      expect(updateSettings.status(), `${roleCase.label} PATCH organization settings`).toBe(403);
      const samplePoId = "00000000-0000-0000-0000-000000000000";
      const sampleDocumentId = "00000000-0000-0000-0000-000000000001";
      const addPoDocument = await request(page, token, "POST", `/bid/purchase-orders/${samplePoId}/documents`, {});
      expect(addPoDocument.status(), `${roleCase.label} POST PO document`).toBe(403);
      const updatePoDocument = await request(page, token, "PATCH", `/bid/purchase-orders/${samplePoId}/documents/${sampleDocumentId}`, {});
      expect(updatePoDocument.status(), `${roleCase.label} PATCH PO document`).toBe(403);
      const deletePoDocument = await request(page, token, "DELETE", `/bid/purchase-orders/${samplePoId}/documents/${sampleDocumentId}`);
      expect(deletePoDocument.status(), `${roleCase.label} DELETE PO document`).toBe(403);
      const createBudget = await request(page, token, "POST", "/bid/budgets", {});
      expect(createBudget.status(), `${roleCase.label} POST budget`).toBe(roleCase.canCreate ? 400 : 403);
      const createRequest = await request(page, token, "POST", "/bid/iravya-procurement/requests", {});
      expect(createRequest.status(), `${roleCase.label} POST Iravya request`).toBe(roleCase.canCreate ? 400 : 403);

      const vendorStamp = String(Date.now());
      const vendorPayload = {
        name: `Synthetic ${roleCase.label} Vendor ${vendorStamp.slice(-6)}`,
        legalName: `Synthetic ${roleCase.label} Vendor Private Limited`,
        gst: `29AABCU${vendorStamp.slice(-5, -1)}R1Z${vendorStamp.slice(-1)}`,
        pan: `AABCU${vendorStamp.slice(-5, -1)}R`,
        category: "Office Supplies",
        categories: ["Office Supplies"],
        contactPerson: "Synthetic QA Contact",
        email: `synthetic-${roleCase.label.toLowerCase()}-vendor-${vendorStamp}@example.invalid`,
        phone: "9876543210",
        location: "Pune",
        address: "1 Synthetic Role Test Road",
      };
      if (roleCase.canCreate) {
        const createVendor = await request(page, token, "POST", "/bid/vendors", vendorPayload);
        const createdVendorPayload = await createVendor.json();
        expect(createVendor.status(), `${roleCase.label} POST /bid/vendors: ${JSON.stringify(createdVendorPayload)}`).toBe(201);
        staffVendorId = createdVendorPayload.data.id;
        expect(staffVendorId).toBeTruthy();
        staffVendorUpdate = { ...vendorPayload, name: `${vendorPayload.name} Updated` };
        const updateVendor = await request(page, token, "PATCH", `/bid/vendors/${staffVendorId}`, staffVendorUpdate);
        expect(updateVendor.status(), `${roleCase.label} PATCH /bid/vendors/:id: ${await updateVendor.text()}`).toBe(200);

        const optionsResponse = await request(page, token, "GET", "/bid/options/rfq-form");
        expect(optionsResponse.status()).toBe(200);
        const optionsPayload = await optionsResponse.json();
        const options = optionsPayload.data ?? optionsPayload;
        const departmentOption = options.departments?.[0];
        const department = typeof departmentOption === "string"
          ? departmentOption
          : departmentOption?.value ?? departmentOption?.label;
        const categoryOption = options.departmentCategories?.[department]?.[0];
        const category = typeof categoryOption === "string"
          ? categoryOption
          : categoryOption?.value ?? categoryOption?.label;
        expect(department).toBeTruthy();
        expect(category).toBeTruthy();
        const staffRfq = await request(page, token, "POST", "/bid/rfqs", {
          title: `Synthetic Staff RFQ ${vendorStamp}`,
          description: "Synthetic Staff permission and persistence check.",
          requestingDept: department,
          category,
          currency: "INR",
          submissionDeadline: new Date(Date.now() + 86_400_000).toISOString(),
          expectedDelivery: new Date(Date.now() + 5 * 86_400_000).toISOString(),
          allowNegotiations: false,
          rfqType: "PUBLIC",
          vendorSelectionMode: "OPEN",
          invitedVendorIds: [],
          budgetAmount: 10000,
          lineItems: [{ lineCode: "STAFF-ROLE-1", name: "Synthetic Staff role test item", quantity: 1, uom: "Each" }],
        });
        const staffRfqPayload = await staffRfq.json();
        expect(staffRfq.status(), `${roleCase.label} valid POST /bid/rfqs: ${JSON.stringify(staffRfqPayload)}`).toBe(201);
        staffRfqId = staffRfqPayload.data?.id ?? staffRfqPayload.data?.rfq?.id;
        expect(staffRfqId).toBeTruthy();
        await page.goto("/buyer/create-bid");
        await expect(page.getByRole("heading", { name: "Create Bid" })).toBeVisible();
        await expect(page.getByRole("textbox", { name: "* RFQ Title" })).toBeVisible();
        await expect(page.getByRole("button", { name: "Next", exact: true })).toBeEnabled();
      } else {
        const createVendor = await request(page, token, "POST", "/bid/vendors", vendorPayload);
        expect(createVendor.status(), `${roleCase.label} POST /bid/vendors`).toBe(403);
        expect(staffVendorId).toBeTruthy();
        expect(staffRfqId).toBeTruthy();
        const readStaffRfq = await request(page, token, "GET", `/bid/rfqs/${staffRfqId}`);
        expect(readStaffRfq.status(), `${roleCase.label} GET Staff-created RFQ`).toBe(200);
        expect(await readStaffRfq.text()).toContain(staffRfqId);
        const updateStaffRfq = await request(page, token, "PATCH", `/bid/rfqs/${staffRfqId}`, { title: "Viewer must not change Staff RFQ" });
        expect(updateStaffRfq.status(), `${roleCase.label} PATCH Staff-created RFQ`).toBe(403);
        const publishStaffRfq = await request(page, token, "POST", `/bid/rfqs/${staffRfqId}/publish`, {});
        expect(publishStaffRfq.status(), `${roleCase.label} publish Staff-created RFQ`).toBe(403);
        const readStaffVendor = await request(page, token, "GET", `/bid/vendors/${staffVendorId}`);
        expect(readStaffVendor.status(), `${roleCase.label} GET Staff-created vendor`).toBe(200);
        expect(await readStaffVendor.text()).toContain(staffVendorId);
        const updateStaffVendor = await request(page, token, "PATCH", `/bid/vendors/${staffVendorId}`, staffVendorUpdate);
        expect(updateStaffVendor.status(), `${roleCase.label} PATCH Staff-created vendor`).toBe(403);
        const deleteStaffVendor = await request(page, token, "DELETE", `/bid/vendors/${staffVendorId}`);
        expect(deleteStaffVendor.status(), `${roleCase.label} DELETE Staff-created vendor`).toBe(403);
      }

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

test("Admin can validate, invite, edit within plan limits, export, resend, and remove a synthetic team member", async ({ page }, testInfo) => {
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
  expect(promoteResponse.status()).toBe(403);
  await expect(page.getByText("Business plan allows 2 org admins (currently 2). Upgrade to add more.", { exact: true })).toBeVisible();
  // The rejected promotion must not partially persist the edited name or role.
  // Reload before the allowed edit so this check does not race the mutation
  // button's loading state or reuse stale form values after a 403 response.
  const refreshedTeamPromise = page.waitForResponse((response) =>
    response.request().method() === "GET" && new URL(response.url()).pathname.endsWith("/api/v1/auth/buyer-team"),
  );
  await page.reload();
  expect((await refreshedTeamPromise).status()).toBe(200);
  await expect(page.getByPlaceholder("Full name")).toHaveValue(initialName);
  // Ant Design's readonly combobox input has no text value; assert its visible selected label.
  await expect(page.getByText("Procurement Officer", { exact: true })).toBeVisible();
  await page.getByPlaceholder("Full name").fill(editedName);
  const editResponsePromise = page.waitForResponse((response) =>
    response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith(`/api/v1/auth/buyer-team/${memberId}`),
  );
  await expect(page.getByRole("button", { name: "Save changes", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Save changes", exact: true }).click();
  expect((await editResponsePromise).status()).toBe(200);
  await expect(page.getByRole("heading", { name: editedName })).toBeVisible();
  await expect(page.getByText("Procurement Officer", { exact: true }).first()).toBeVisible();
  await page.reload();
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

  await page.getByRole("button", { name: /delete Remove/ }).click();
  let confirmDialog = page.locator(".ant-modal-confirm:visible");
  await expect(confirmDialog).toContainText("Remove team member?");
  await confirmDialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("heading", { name: editedName })).toBeVisible();

  await page.getByRole("button", { name: /delete Remove/ }).click();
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
