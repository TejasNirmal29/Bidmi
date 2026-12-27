import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.resolve("../backend/package.json"));
const ExcelJS = require("exceljs");
const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));
const apiBase = `${process.env.BIDMI_E2E_BACKEND_URL?.replace(/\/$/, "")}/api/v1`;

async function api(page, token, method, route, data) {
  const response = await page.request.fetch(`${apiBase}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    ...(data !== undefined ? { data } : {}),
  });
  let payload = {};
  try { payload = await response.json(); } catch {}
  return { response, payload, data: payload?.data ?? payload };
}

test("Staff reads data-backed buyer reports and exports matching KPI values", async ({ page }) => {
  test.setTimeout(120_000);
  expect(apiBase).not.toContain("undefined");
  await page.goto(`/auth/buyer-login/${fixtures.organization.slug}`);
  await page.getByPlaceholder("Email Address").fill(fixtures.buyerStaff.email);
  await page.getByPlaceholder("Password").fill(fixtures.buyerStaff.password);
  const loginPromise = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/buyer/login"),
  );
  await page.getByRole("button", { name: /sign in/i }).click();
  const loginResponse = await loginPromise;
  expect(loginResponse.status(), await loginResponse.text()).toBe(200);
  await expect(page).toHaveURL(/\/buyer\/home/);
  const token = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
  expect(token).toBeTruthy();

  const before = await api(page, token, "GET", "/bid/reports/buyer");
  expect(before.response.status(), JSON.stringify(before.payload)).toBe(200);
  const options = await api(page, token, "GET", "/bid/options/rfq-form");
  expect(options.response.status()).toBe(200);
  const departmentOption = options.data.departments?.[0];
  const department = typeof departmentOption === "string" ? departmentOption : departmentOption?.value ?? departmentOption?.label;
  const categoryOption = options.data.departmentCategories?.[department]?.[0];
  const category = typeof categoryOption === "string" ? categoryOption : categoryOption?.value ?? categoryOption?.label;
  expect(department).toBeTruthy();
  expect(category).toBeTruthy();

  const created = await api(page, token, "POST", "/bid/rfqs", {
    title: `Synthetic Staff report source ${Date.now()}`,
    description: "Synthetic report data created for the Staff report access check.",
    requestingDept: department,
    category,
    currency: "INR",
    submissionDeadline: new Date(Date.now() + 86_400_000).toISOString(),
    expectedDelivery: new Date(Date.now() + 5 * 86_400_000).toISOString(),
    allowNegotiations: false,
    rfqType: "PUBLIC",
    vendorSelectionMode: "OPEN",
    invitedVendorIds: [],
    budgetAmount: 1000,
    documentRequirements: [],
    lineItems: [{ lineCode: "STAFF-REPORT-1", name: "Synthetic report source item", quantity: 1, uom: "Each" }],
  });
  expect(created.response.status(), JSON.stringify(created.payload)).toBe(201);
  const rfqId = created.data.id ?? created.data.rfq?.id;
  expect(rfqId).toBeTruthy();
  const published = await api(page, token, "POST", `/bid/rfqs/${rfqId}/publish`, {});
  expect(published.response.ok(), JSON.stringify(published.payload)).toBeTruthy();

  const after = await api(page, token, "GET", "/bid/reports/buyer");
  expect(after.response.status()).toBe(200);
  const expectedTotal = before.data.executive.kpis.totalRfqs + 1;
  expect(after.data.executive.kpis.totalRfqs).toBe(expectedTotal);
  expect(after.data.executive.kpis.activeRfqs).toBe(before.data.executive.kpis.activeRfqs + 1);

  await page.goto("/buyer/reports");
  await expect(page.getByRole("heading", { name: "Procurement Reporting & Analytics" })).toBeVisible();
  const totalCard = page.locator(".ant-card").filter({ hasText: "Total RFQs" }).first();
  await expect(totalCard).toContainText(String(expectedTotal));
  await expect(page.getByRole("button", { name: /Export/ }).first()).toBeVisible();

  const exported = await api(page, token, "GET", "/bid/reports/buyer/export");
  expect(exported.response.status(), JSON.stringify(exported.payload)).toBe(200);
  expect(exported.response.headers()["content-type"]).toContain("spreadsheetml.sheet");
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await exported.response.body()));
  const executive = workbook.getWorksheet("Executive KPIs");
  expect(executive).toBeTruthy();
  const totalRow = executive.getRows(2, executive.rowCount - 1).find((row) => row.getCell(1).text === "totalRfqs");
  expect(totalRow?.getCell(2).text).toBe(String(expectedTotal));
});
