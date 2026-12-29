import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { extractPdfText } from "./helpers/pdf-text.mjs";

const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));
const apiBase = "/api/v1";

function procurementFixture() {
  const fixtureIndex = Number(process.env.PHASE19_FIXTURE_INDEX ?? 0);
  return fixtures.phase19ProcurementRuns?.[fixtureIndex] ?? fixtures.phase18Procurement;
}

async function login(page, account, portal, organizationSlug) {
  await page.goto(`/auth/${portal}-login/${organizationSlug}`);
  await page.getByRole("textbox", { name: portal === "vendor" ? "Vendor Email Address" : "Email Address" }).fill(account.email);
  await page.getByPlaceholder("Password").fill(account.password);
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/api/v1/auth/${portal}/login`),
  );
  await page.getByRole("button", { name: /sign in/i }).click();
  const response = await responsePromise;
  expect(response.status(), await response.text()).toBe(200);
  await expect(page).toHaveURL(portal === "vendor" ? /\/vendor\// : /\/buyer\/home/);
  const token = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
  expect(token).toBeTruthy();
  return token;
}

async function api(page, token, method, route, data) {
  const response = await page.request.fetch(`${apiBase}${route}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(data !== undefined ? { data } : {}),
  });
  let payload = {};
  try { payload = await response.json(); } catch {}
  return { response, payload, data: payload?.data ?? payload };
}

test.describe.serial("Buyer high priority open gaps", () => {
  test("Organization MFA policy forces Buyer and Vendor setup at login", async ({ browser }) => {
    test.setTimeout(150_000);
    const procurement = procurementFixture();
    expect(procurement?.buyer?.email).toBeTruthy();
    expect(procurement?.vendor?.email).toBeTruthy();
    const adminContext = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL });
    const adminPage = await adminContext.newPage();
    let adminToken;
    let originalPolicy;
    try {
      adminToken = await login(adminPage, procurement.buyer, "buyer", procurement.organization.slug);
      const current = await api(adminPage, adminToken, "GET", "/auth/mfa/policy");
      expect(current.response.status(), JSON.stringify(current.payload)).toBe(200);
      originalPolicy = {
        requireMfaBuyers: Boolean(current.data.requireMfaBuyers),
        requireMfaVendors: Boolean(current.data.requireMfaVendors),
      };

      const enabled = await api(adminPage, adminToken, "PATCH", "/auth/mfa/policy", {
        requireMfaBuyers: true,
        requireMfaVendors: true,
      });
      expect(enabled.response.status(), JSON.stringify(enabled.payload)).toBe(200);
      expect(enabled.data).toMatchObject({ requireMfaBuyers: true, requireMfaVendors: true });

      for (const target of [
        { portal: "buyer", account: procurement.buyer },
        { portal: "vendor", account: procurement.vendor },
      ]) {
        const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL });
        const page = await context.newPage();
        try {
          await page.goto(`/auth/${target.portal}-login/${procurement.organization.slug}`);
          const emailPlaceholder = target.portal === "vendor" ? "Vendor Email Address" : "Email Address";
          await page.getByPlaceholder(emailPlaceholder).fill(target.account.email);
          await page.getByPlaceholder("Password").fill(target.account.password);
          const loginResponsePromise = page.waitForResponse((response) =>
            response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/api/v1/auth/${target.portal}/login`),
          );
          await page.getByRole("button", { name: /sign in/i }).click();
          const loginResponse = await loginResponsePromise;
          expect(loginResponse.status(), `${target.portal} login response`).toBe(200);
          const loginPayload = (await loginResponse.json()).data;
          expect(loginPayload).toMatchObject({ mfaSetupRequired: true });
          expect(loginPayload.mfaToken).toBeTruthy();
          expect(loginPayload.accessToken).toBeFalsy();
          await expect(page).toHaveURL(new RegExp(`/auth/${target.portal}-mfa`));
          await expect(page.getByRole("heading", { name: "Set up MFA" })).toBeVisible();
          await expect(page.getByText("Your organization requires two-factor authentication", { exact: true })).toBeVisible();
        } finally {
          await context.close();
        }
      }
    } finally {
      if (adminToken && originalPolicy) {
        const restored = await api(adminPage, adminToken, "PATCH", "/auth/mfa/policy", originalPolicy).catch(() => null);
        if (restored) expect(restored.response.status(), JSON.stringify(restored.payload)).toBe(200);
      }
      await adminContext.close();
    }
  });

  test("Generated PO PDF includes organization branding and saved default terms", async ({ browser }) => {
    test.setTimeout(90_000);
    const procurement = procurementFixture();
    const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL });
    const page = await context.newPage();
    try {
      const buyerToken = await login(page, procurement.buyer, "buyer", procurement.organization.slug);
      const stamp = String(Date.now()).slice(-8);
      const companyName = `Synthetic PDF Buyer ${stamp}`;
      const streetAddress = `${stamp} Synthetic Invoice Road`;
      const terms = `Terms of Purchase\nSynthetic PDF terms clause ${stamp}`;
      const savedBranding = await api(page, buyerToken, "PATCH", "/bid/options/po-branding", {
        companyName,
        companyAddress: streetAddress,
        companyCity: "Synthetic City",
        companyState: "Synthetic State",
        companyPincode: "411001",
        poDefaultTerms: terms,
      });
      expect(savedBranding.response.status(), JSON.stringify(savedBranding.payload)).toBe(200);

      const created = await api(page, buyerToken, "POST", "/bid/purchase-orders/legacy", {
        vendorId: procurement.vendor.id,
        netPayableAmount: 1234.5,
        fileUrl: `/uploads/qa-missing-original-${stamp}.pdf`,
        displayName: `Synthetic original ${stamp}.pdf`,
      });
      expect(created.response.status(), JSON.stringify(created.payload)).toBe(201);
      const po = created.data.purchaseOrder ?? created.data;
      expect(po.id).toBeTruthy();
      expect(po.status).toBe("DRAFT");
      expect(po.termsAndConditions).toContain(`Synthetic PDF terms clause ${stamp}`);

      const exported = await page.request.get(`${apiBase}/bid/purchase-orders/${po.id}/export/pdf`, {
        headers: { Authorization: `Bearer ${buyerToken}` },
      });
      expect(exported.status(), await exported.text()).toBe(200);
      expect(exported.headers()["content-type"]).toContain("application/pdf");
      const pdf = await exported.body();
      expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
      const text = extractPdfText(pdf);
      expect(text).toContain(companyName);
      expect(text).toContain(streetAddress);
      expect(text).toContain("Synthetic City");
      expect(text).toContain("Synthetic State");
      expect(text).toContain(`Synthetic PDF terms clause ${stamp}`);
    } finally {
      await context.close();
    }
  });

  test("Admin can close and reopen an RFQ while Staff cannot reopen it", async ({ browser }) => {
    test.setTimeout(90_000);
    const procurement = procurementFixture();
    const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL });
    const staffContext = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL });
    const adminPage = await context.newPage();
    const staffPage = await staffContext.newPage();
    try {
      const adminToken = await login(adminPage, procurement.buyer, "buyer", procurement.organization.slug);
      const staffToken = await login(staffPage, procurement.buyerStaff, "buyer", procurement.organization.slug);
      const options = await api(adminPage, adminToken, "GET", "/bid/options/rfq-form");
      expect(options.response.status()).toBe(200);
      const departmentOption = options.data.departments?.[0];
      const department = typeof departmentOption === "string" ? departmentOption : departmentOption?.value ?? departmentOption?.label;
      const categoryOption = options.data.departmentCategories?.[department]?.[0];
      const category = typeof categoryOption === "string" ? categoryOption : categoryOption?.value ?? categoryOption?.label;
      expect(department).toBeTruthy();
      expect(category).toBeTruthy();

      const created = await api(adminPage, adminToken, "POST", "/bid/rfqs", {
        title: `Synthetic reopen permission RFQ ${Date.now()}`,
        description: "Isolated check of buyer RFQ close and reopen permissions.",
        requestingDept: department,
        category,
        currency: "INR",
        submissionDeadline: new Date(Date.now() + 86_400_000).toISOString(),
        expectedDelivery: new Date(Date.now() + 5 * 86_400_000).toISOString(),
        allowNegotiations: false,
        rfqType: "PRIVATE",
        vendorSelectionMode: "SPECIFIC",
        invitedVendorIds: [procurement.vendor.id],
        budgetAmount: 1000,
        documentRequirements: [],
        lineItems: [{ lineCode: "REOPEN-1", name: "Synthetic reopen check item", quantity: 1, uom: "Each" }],
      });
      expect(created.response.status(), JSON.stringify(created.payload)).toBe(201);
      const rfqId = created.data.id ?? created.data.rfq?.id;
      expect(rfqId).toBeTruthy();
      const published = await api(adminPage, adminToken, "POST", `/bid/rfqs/${rfqId}/publish`, {});
      expect(published.response.ok(), JSON.stringify(published.payload)).toBeTruthy();

      const deniedReopen = await api(staffPage, staffToken, "POST", `/bid/rfqs/${rfqId}/reopen-rfq`, {
        reason: "Staff must not reopen this RFQ.",
        submissionDeadline: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      });
      expect(deniedReopen.response.status()).toBe(403);

      const closed = await api(adminPage, adminToken, "POST", `/bid/rfqs/${rfqId}/close`, {});
      expect(closed.response.ok(), JSON.stringify(closed.payload)).toBeTruthy();
      expect(closed.data.status).toBe("CLOSED");
      const deadline = new Date(Date.now() + 3 * 86_400_000).toISOString();
      const reopened = await api(adminPage, adminToken, "POST", `/bid/rfqs/${rfqId}/reopen-rfq`, {
        reason: "Synthetic reopen workflow verification.",
        submissionDeadline: deadline,
      });
      expect(reopened.response.ok(), JSON.stringify(reopened.payload)).toBeTruthy();
      expect(reopened.data.status).toBe("OPEN");
      expect(new Date(reopened.data.submissionDeadline).getTime()).toBe(new Date(deadline).getTime());
      const persisted = await api(adminPage, adminToken, "GET", `/bid/rfqs/${rfqId}`);
      expect(persisted.response.status()).toBe(200);
      const rfq = persisted.data.rfq ?? persisted.data;
      expect(rfq.status).toBe("OPEN");
      expect(new Date(rfq.submissionDeadline).getTime()).toBe(new Date(deadline).getTime());
    } finally {
      await context.close();
      await staffContext.close();
    }
  });
});
