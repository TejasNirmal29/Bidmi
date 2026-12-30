import { expect, test } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.resolve("../backend/package.json"));
const ExcelJS = require("exceljs");
const { generate: generateTotp } = require("otplib");
const backendBase = process.env.BIDMI_E2E_BACKEND_URL?.replace(/\/$/, "");
if (!backendBase) throw new Error("BIDMI_E2E_BACKEND_URL is required for the isolated procurement E2E");
const apiBase = `${backendBase}/api/v1`;
const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));
let issuedWorkflow;
let awardedWorkflow;
let buyerStorageState;
let buyerWorkflowToken;
let vendorStorageState;
let vendorWorkflowToken;

async function login(page, account, portal = "buyer", orgSlug = fixtures.organization.slug) {
  await page.goto(`/auth/${portal}-login/${orgSlug}`);
  const email = page.getByPlaceholder(portal === "vendor" ? "Vendor Email Address" : "Email Address");
  const password = page.getByPlaceholder("Password");
  await expect(email).toBeVisible({ timeout: 20_000 });
  await expect(password).toBeVisible({ timeout: 20_000 });
  await email.fill(account.email);
  await password.fill(account.password);
  const loginResponsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith(`/api/v1/auth/${portal}/login`);
  }, { timeout: 20_000 });
  await page.getByRole("button", { name: /sign in/i }).click();
  const loginResponse = await loginResponsePromise;
  expect(loginResponse.status(), await loginResponse.text()).toBe(200);
  await expect(page).toHaveURL(portal === "vendor" ? /\/vendor\// : /\/buyer\/home/);
  const accessToken = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
  expect(accessToken).toBeTruthy();
  return accessToken;
}

async function api(page, token, method, route, body) {
  const response = await page.request.fetch(`${apiBase}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { data: body } : {}),
  });
  let payload = {};
  try { payload = await response.json(); } catch {}
  return { response, payload, data: payload?.data ?? payload };
}

function findVendor(payload, email, vendorCode) {
  const root = payload?.data ?? payload;
  const candidates = [root?.data, root?.vendors, root?.results, root?.items, root];
  for (const candidate of candidates) {
    if (!Array.isArray(candidate)) continue;
    const match = candidate.find((vendor) => vendor.primaryEmail === email || vendor.email === email || vendor.user?.email === email || vendor.code === vendorCode);
    if (match) return match;
  }
  return null;
}

test.describe.serial("Procurement workflow", () => {
test("synthetic Buyer and Vendor complete private RFQ to quotation, evaluation, and awarded L1", async ({ browser }) => {
  // Stop at the persisted award so the complete UI lifecycle stays within one
  // focused scenario budget. PO approval/issue and vendor acknowledgement run
  // as following tests against the same disposable workflow fixture.
  test.setTimeout(300_000);
  const pageErrors = [];
  const serverErrors = [];
  const makePage = async () => {
    const page = await browser.newPage();
    page.on("pageerror", (error) => pageErrors.push(error.message));
    page.on("response", (response) => {
      if (response.status() >= 500) serverErrors.push(`${response.status()} ${new URL(response.url()).pathname}`);
    });
    return page;
  };
  const buyerPage = await makePage();
  let vendorPage;
  try {
    const fixtureIndex = Number(process.env.PHASE19_FIXTURE_INDEX ?? 0);
    const procurement = fixtures.phase19ProcurementRuns?.[fixtureIndex] ?? fixtures.phase18Procurement;
    expect(procurement?.vendor?.code).toBeTruthy();
    const buyerToken = await login(buyerPage, procurement.buyer, "buyer", procurement.organization.slug);
    // This lifecycle explicitly verifies the enabled self-approval path. New
    // organizations default to disabled, so configure the disposable tenant
    // through the authorized organization-settings API before creating its PO.
    const selfApprovalPolicy = await api(buyerPage, buyerToken, "PATCH", "/bid/options/po-branding", {
      allowAdminSelfApproval: true,
    });
    expect(selfApprovalPolicy.response.status(), JSON.stringify(selfApprovalPolicy.payload)).toBe(200);
    expect(selfApprovalPolicy.data.allowAdminSelfApproval).toBe(true);
    buyerWorkflowToken = buyerToken;
    buyerStorageState = await buyerPage.context().storageState();
    const options = await api(buyerPage, buyerToken, "GET", "/bid/options/rfq-form");
    expect(options.response.status()).toBe(200);
    const optionData = options.data;
    const department = optionData.departments?.[0]?.value ?? optionData.departments?.[0]?.label ?? optionData.departments?.[0];
    const categoryList = optionData.departmentCategories?.[department] ?? [];
    const firstCategory = categoryList[0];
    const category = typeof firstCategory === "string" ? firstCategory : firstCategory?.value ?? firstCategory?.label;
    expect(department).toBeTruthy();
    expect(category, JSON.stringify(optionData.departmentCategories)).toBeTruthy();

    const budgetYear = new Date().getUTCFullYear();
    const yearLines = categoryList.map((item) => {
      const value = typeof item === "string" ? item : item.value ?? item.label;
      return { category: value, amount: value.toLowerCase() === category.toLowerCase() ? 100 : 0 };
    });
    const budget = await api(buyerPage, buyerToken, "POST", "/bid/budgets", {
      department,
      year: budgetYear,
      includeMonth: false,
      currency: "INR",
      yearLines,
    });
    expect(budget.response.status(), JSON.stringify(budget.payload)).toBe(201);

    const vendorSearch = await api(buyerPage, buyerToken, "GET", `/bid/options/vendors/search?search=${encodeURIComponent(procurement.vendor.code)}&page=1&limit=50`);
    expect(vendorSearch.response.status()).toBe(200);
    const vendor = findVendor(vendorSearch.payload, procurement.vendor.email, procurement.vendor.code);
    expect(vendor?.id, "synthetic vendor must resolve through the authorized vendor picker").toBeTruthy();

    const rfqTitle = `Phase 18 procurement E2E ${new Date().toISOString()}`;
    const created = await api(buyerPage, buyerToken, "POST", "/bid/rfqs", {
      title: rfqTitle,
      category,
      requestingDept: department,
      currency: "INR",
      description: "Synthetic isolated procurement workflow verification.",
      submissionDeadline: new Date(Date.now() + 86_400_000).toISOString(),
      expectedDelivery: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      allowNegotiations: true,
      rfqType: "PRIVATE",
      vendorSelectionMode: "SPECIFIC",
      invitedVendorIds: [vendor.id],
      budgetAmount: 10000,
      lineItems: [{ lineCode: "P18-001", name: "Synthetic test item", description: "Workflow test only", quantity: 2, uom: "Each" }],
    });
    expect(created.response.status(), JSON.stringify(created.payload)).toBe(201);
    const rfqId = created.data.id ?? created.data.rfq?.id;
    expect(rfqId).toBeTruthy();
    const published = await api(buyerPage, buyerToken, "POST", `/bid/rfqs/${rfqId}/publish`, {});
    expect(published.response.status(), JSON.stringify(published.payload)).toBe(400);
    expect(JSON.stringify(published.payload)).toContain("Missing required buyer package documents");
    for (const documentType of ["BOQ (Bill of Quantities)", "Technical Specifications"]) {
      const attached = await buyerPage.request.post(`${apiBase}/bid/rfqs/${rfqId}/attachments`, {
        headers: { Authorization: `Bearer ${buyerToken}` },
        multipart: {
          documentType,
          displayName: `Phase 18 synthetic ${documentType}`,
          files: { name: `${documentType.startsWith("BOQ") ? "boq" : "technical-specifications"}.pdf`, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% synthetic Phase 18 procurement evidence\n%%EOF\n") },
        },
      });
      expect(attached.status(), await attached.text()).toBe(201);
    }
    const publishedWithDocs = await api(buyerPage, buyerToken, "POST", `/bid/rfqs/${rfqId}/publish`, {});
    expect(publishedWithDocs.response.ok(), JSON.stringify(publishedWithDocs.payload)).toBeTruthy();
    const detail = await api(buyerPage, buyerToken, "GET", `/bid/rfqs/${rfqId}`);
    expect(detail.response.status()).toBe(200);
    const rfq = detail.data.rfq ?? detail.data;
    const line = rfq.lineItems?.[0];
    expect(line?.id).toBeTruthy();

    // The supported publish operation persists OPEN directly; there is no
    // separate post-publish action in this lifecycle for the browser to trigger.
    vendorPage = await makePage();
    const vendorToken = await login(vendorPage, procurement.vendor, "vendor", procurement.organization.slug);
    vendorWorkflowToken = vendorToken;
    vendorStorageState = await vendorPage.context().storageState();
    const invitations = await api(vendorPage, vendorToken, "GET", "/bid/vendor/invitations");
    expect(invitations.response.status()).toBe(200);
    expect(JSON.stringify(invitations.payload)).toContain(rfqId);

    const quoteBody = {
      asDraft: false,
      lines: [{ rfqLineItemId: line.id, quantity: 2, unitPrice: 125, gstPercent: 18, freightAmount: 0, warrantyMonths: 12 }],
      deliveryLeadDays: 4,
      paymentTerms: "Net 30 days",
      quoteValidUntil: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      isTechnicallyCompliant: true,
    };
    const invalidQuote = await api(vendorPage, vendorToken, "POST", `/bid/rfqs/${rfqId}/quotations`, quoteBody);
    expect(invalidQuote.response.status()).toBe(400);
    expect(JSON.stringify(invalidQuote.payload)).toContain("Missing required vendor submission documents");
    // Exercise the vendor's real quotation form and submit action. Required
    // synthetic documents, pricing and commercial terms are provided through
    // the actual Vendor portal controls.
    await vendorPage.goto(`/vendor/bids/${rfqId}`);
    await expect(vendorPage.getByRole("heading").first()).toBeVisible();
    await vendorPage.getByRole("tab", { name: "Quotation" }).click();
    const vendorDocRequirements = (rfq.documentRequirements ?? [])
      .filter((requirement) => requirement.audience === "VENDOR_SUBMISSION")
      .slice()
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const technicalRequirements = vendorDocRequirements.filter((requirement) => requirement.isTechnical);
    const requiredTechnicalRequirements = technicalRequirements.filter((requirement) => requirement.isRequired);
    const renderedDocumentTypes = technicalRequirements.length > 0 && requiredTechnicalRequirements.length > 0
      ? [
          ...technicalRequirements,
          ...vendorDocRequirements.filter((requirement) => !requirement.isTechnical),
        ]
      : vendorDocRequirements;
    const documentInputs = vendorPage.locator("input[type='file']");
    await expect(documentInputs).toHaveCount(renderedDocumentTypes.length);
    for (const [documentType, fileName] of [
      ["Commercial Proposal", "commercial-proposal.pdf"],
      ["Compliance Certificate", "compliance-certificate.pdf"],
    ]) {
      const inputIndex = renderedDocumentTypes.findIndex((requirement) => requirement.documentType === documentType);
      expect(inputIndex, `${documentType} must have a corresponding UI upload control`).toBeGreaterThanOrEqual(0);
      const fileInput = documentInputs.nth(inputIndex);
      await fileInput.setInputFiles({
        name: fileName,
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4\n% synthetic Phase 18 vendor evidence\n%%EOF\n"),
      });
      await expect(vendorPage.getByText(fileName, { exact: true })).toBeVisible({ timeout: 30_000 });
      // The filename appears as soon as the local placeholder is created.
      // Wait for the server-confirmed upload marker before submitting a quote
      // that requires the linked document.
      await expect(vendorPage.getByText(fileName, { exact: true }).locator("..").locator("..")).toContainText("✓ uploaded", { timeout: 30_000 });
    }
    const priceInput = vendorPage.getByLabel(/Unit price/i).first();
    await expect(priceInput).toBeVisible();
    await priceInput.fill("125");
    const warrantyInput = vendorPage.getByRole("spinbutton", { name: "Warranty (months)" });
    await expect(warrantyInput).toBeVisible();
    await warrantyInput.fill("12");
    await vendorPage.getByLabel("Delivery lead (days)").fill("4");
    const paymentTerms = vendorPage.getByLabel("Payment terms");
    await paymentTerms.click();
    await paymentTerms.press("ArrowDown");
    await paymentTerms.press("Enter");
    await vendorPage.getByLabel("I confirm that my offer meets the RFQ technical requirements").check();
    const submitQuotation = vendorPage.getByRole("button", { name: "Submit quotation" });
    await expect(submitQuotation).toBeEnabled({ timeout: 30_000 });
    await submitQuotation.click();
    await expect(vendorPage.getByRole("button", { name: "Submit revision" })).toBeVisible({ timeout: 30_000 });
    const quote = await api(buyerPage, buyerToken, "GET", `/bid/rfqs/${rfqId}/quotations`);
    expect(quote.response.status()).toBe(200);
    const submittedQuote = quote.data.find((item) => item.vendorId === vendor.id);
    expect(submittedQuote?.status).toBe("SUBMITTED");
    expect(JSON.stringify(submittedQuote)).toContain("125");

    await vendorPage.goto("/vendor/all-bids");
    await expect(vendorPage.getByRole("heading", { name: "Invited RFQs" })).toBeVisible();
    await vendorPage.getByPlaceholder("Search RFQs...").fill(rfqTitle);
    const quotedRfqRow = vendorPage.getByRole("row").filter({ hasText: rfqTitle });
    await expect(quotedRfqRow).toBeVisible({ timeout: 30_000 });
    await expect(quotedRfqRow).toContainText("Submitted");
    const vendorInvitationFilter = vendorPage.getByRole("combobox").first();
    await vendorInvitationFilter.click();
    await vendorPage.locator(".ant-select-item-option:visible").filter({ hasText: /^Quoted$/ }).click();
    await expect(quotedRfqRow).toBeVisible();
    await quotedRfqRow.getByRole("button", { name: "View" }).click();
    await expect(vendorPage).toHaveURL(new RegExp(`/vendor/bids/${rfqId}(?:\\?.*)?$`));

    const negotiation = await api(buyerPage, buyerToken, "POST", `/bid/rfqs/${rfqId}/negotiations`, { vendorId: vendor.id, openingMessage: "Please confirm delivery lead time for this synthetic RFQ." });
    expect([200, 201]).toContain(negotiation.response.status());
    const threadId = negotiation.data.id ?? negotiation.data.negotiation?.id;
    expect(threadId).toBeTruthy();
    await vendorPage.goto(`/vendor/negotiations?rfqId=${encodeURIComponent(rfqId)}`);
    await expect(vendorPage.getByRole("heading", { name: "Negotiations" })).toBeVisible();
    const vendorNegotiationChat = vendorPage.locator(".negotiation-inbox__chat");
    await expect(vendorNegotiationChat.getByText("Please confirm delivery lead time for this synthetic RFQ.", { exact: true })).toBeVisible();
    await vendorPage.getByPlaceholder("Reply to the buyer").fill("Confirmed: four days.");
    const vendorSendButton = vendorNegotiationChat.locator(".negotiation-inbox__composer-send button");
    await expect(vendorSendButton).toBeEnabled();
    const [vendorReply] = await Promise.all([
      vendorPage.waitForResponse((response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/negotiations/${threadId}/messages`),
      { timeout: 30_000 }),
      vendorSendButton.click(),
    ]);
    expect([200, 201], await vendorReply.text()).toContain(vendorReply.status());
    await expect(vendorNegotiationChat.getByText("Confirmed: four days.", { exact: true })).toBeVisible();

    await buyerPage.goto(`/buyer/bids/${rfqId}?tab=negotiations`);
    await expect(buyerPage.getByRole("tab", { name: "Negotiations" })).toHaveAttribute("aria-selected", "true");
    const buyerNegotiationChat = buyerPage.locator(".negotiation-inbox__chat");
    await expect(buyerNegotiationChat.getByText("Confirmed: four days.", { exact: true })).toBeVisible();
    await buyerPage.getByPlaceholder("Reply to live chat").fill("Thanks, please include the delivery lead time in your final quote.");
    const buyerSendButton = buyerNegotiationChat.locator(".negotiation-inbox__composer-send button");
    await expect(buyerSendButton).toBeEnabled();
    const [buyerReply] = await Promise.all([
      buyerPage.waitForResponse((response) =>
        response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/negotiations/${threadId}/messages`),
      { timeout: 30_000 }),
      buyerSendButton.click(),
    ]);
    expect([200, 201], await buyerReply.text()).toContain(buyerReply.status());
    await expect(buyerNegotiationChat.getByText("Thanks, please include the delivery lead time in your final quote.", { exact: true })).toBeVisible();

    const closed = await api(buyerPage, buyerToken, "POST", `/bid/rfqs/${rfqId}/close`, {});
    expect(closed.response.ok(), JSON.stringify(closed.payload)).toBeTruthy();
    const evaluated = await api(buyerPage, buyerToken, "POST", `/bid/rfqs/${rfqId}/evaluate`, {});
    expect(evaluated.response.ok(), JSON.stringify(evaluated.payload)).toBeTruthy();
    // Compare the persisted quote in the Buyer UI, then award through its
    // confirmation dialog. Closing/evaluation currently have no rendered
    // Buyer actions and remain exercised through their authenticated APIs.
    await buyerPage.goto(`/buyer/bids/${rfqId}`);
    await buyerPage.getByRole("tab", { name: "Quotations" }).click();
    const comparedQuoteTable = buyerPage.locator(".ant-table").filter({ hasText: submittedQuote.quotationCode });
    await expect(comparedQuoteTable).toHaveCount(1);
    const evidenceDirectory = path.resolve("test-results/phase2b-evidence");
    await mkdir(evidenceDirectory, { recursive: true });
    await buyerPage.screenshot({ path: path.join(evidenceDirectory, "buyer-quotation-comparison.png"), fullPage: true });
    await buyerPage.getByRole("button", { name: "Award L1" }).click();
    const awardDialog = buyerPage.getByRole("dialog");
    await expect(awardDialog).toContainText(/ranked winner/i);
    const confirmAwardButton = awardDialog.getByRole("button", { name: "Award L1" });
    await expect(confirmAwardButton).toBeVisible();
    await expect(confirmAwardButton).toBeEnabled();
    const awardPostPromise = buyerPage.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith(`/bid/rfqs/${rfqId}/award`)
        && response.request().method() === "POST",
    );
    await confirmAwardButton.click();
    const awardPostResponse = await awardPostPromise;
    expect(awardPostResponse.ok(), await awardPostResponse.text()).toBeTruthy();
    const awardResponse = await api(buyerPage, buyerToken, "GET", `/bid/rfqs/${rfqId}`);
    expect(awardResponse.response.ok(), JSON.stringify(awardResponse.payload)).toBeTruthy();
    await expect.poll(async () => {
      const latest = await api(buyerPage, buyerToken, "GET", `/bid/rfqs/${rfqId}`);
      return JSON.stringify(latest.payload);
    }, { timeout: 20_000 }).toContain(vendor.id);
    await expect(buyerPage.getByText(/Award successful/i)).toBeVisible({ timeout: 20_000 });
    const awarded = await api(buyerPage, buyerToken, "GET", `/bid/rfqs/${rfqId}`);
    expect(awarded.response.ok(), JSON.stringify(awarded.payload)).toBeTruthy();
    expect(JSON.stringify(awarded.payload)).toContain(vendor.id);

    await vendorPage.goto("/vendor/awarded");
    await expect(vendorPage.getByRole("heading", { name: "Awarded" })).toBeVisible();
    const awardedRfqRow = vendorPage.getByRole("row").filter({ hasText: rfqTitle });
    await expect(awardedRfqRow).toBeVisible({ timeout: 30_000 });
    await expect(awardedRfqRow).toContainText("Awarded");

    awardedWorkflow = {
      rfqId,
      rfqTitle,
      vendor: procurement.vendor,
      vendorId: vendor.id,
      buyer: procurement.buyer,
      buyerApprover: procurement.buyerApprover,
      organizationSlug: procurement.organization.slug,
      foreignBuyer: procurement.foreignBuyer,
      foreignOrganizationSlug: procurement.foreignOrganization.slug,
      department,
      category,
      budgetYear,
      budgetId: budget.data.id,
    };

    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  } finally {
    await Promise.all([buyerPage, vendorPage].filter(Boolean).map((page) => page.close()));
  }
});

test("Procurement Admin can reject, resubmit, approve, issue and amend an awarded PO", async ({ browser }) => {
  test.setTimeout(150_000);
  expect(awardedWorkflow?.rfqId, "the preceding UI quote and award scenario must persist").toBeTruthy();
  const buyerContext = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, storageState: buyerStorageState });
  const buyerPage = await buyerContext.newPage();
  const buyerToken = buyerWorkflowToken;
  expect(buyerToken).toBeTruthy();
  try {
    await buyerPage.goto(`/buyer/bids/${awardedWorkflow.rfqId}`);
    await buyerPage.getByRole("button", { name: "Create PO" }).first().click();
    await expect(buyerPage).toHaveURL(/\/buyer\/purchase-orders\/[0-9a-f-]+/i);
    const poId = new URL(buyerPage.url()).pathname.split("/").at(-1);
    expect(poId).toBeTruthy();
    const draftPoRead = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${poId}`);
    expect(draftPoRead.response.status()).toBe(200);
    expect((draftPoRead.data.status ?? draftPoRead.data.purchaseOrder?.status)).toBe("DRAFT");
    await expect(buyerPage.getByText(/Draft/i).first()).toBeVisible();

    // Complete required fields on the rendered PO form before submitting.
    const billTo = buyerPage.locator(".ant-card").filter({ has: buyerPage.getByText("Bill to", { exact: true }) }).first();
    await billTo.getByLabel("Street address").fill("Synthetic PO address, Pune, Maharashtra, 411001");
    const paymentTermsItem = buyerPage.locator(".ant-form-item").filter({ hasText: "Payment terms" }).first();
    const paymentTermsSelect = paymentTermsItem.getByRole("combobox");
    if (!(await paymentTermsSelect.inputValue()).trim()) {
      await paymentTermsSelect.click();
      const net30 = buyerPage.locator(".ant-select-item-option:visible").filter({ hasText: /^Net 30$/ });
      await expect(net30).toBeVisible();
      await net30.click();
    }
    const expectedDelivery = buyerPage.getByLabel("Expected delivery date");
    if (!(await expectedDelivery.inputValue()).trim()) {
      await expectedDelivery.click();
      const picker = buyerPage.locator(".ant-picker-dropdown:visible");
      await expect(picker).toBeVisible();
      const deliveryDate = await buyerPage.evaluate(() => {
        const date = new Date();
        date.setDate(date.getDate() + 5);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      });
      const dateCell = picker.locator(`td[title="${deliveryDate}"]`);
      await expect(dateCell).toBeVisible();
      await expect(dateCell).not.toHaveClass(/ant-picker-cell-disabled/);
      await dateCell.click();
      const okDate = buyerPage.getByRole("button", { name: "OK", exact: true });
      if (await okDate.isVisible().catch(() => false)) await okDate.click();
    }
    const poTerms = buyerPage.locator(".terms-clauses-editor").last();
    if ((await poTerms.count()) > 0) {
      const firstPoClause = poTerms.locator("textarea.terms-clauses-editor__input").first();
      if ((await firstPoClause.count()) > 0 && !(await firstPoClause.inputValue()).trim()) {
        await firstPoClause.fill("Synthetic procurement acceptance terms for this isolated test.");
      }
    }
    const submitForApprovalActions = buyerPage.getByRole("button", { name: "Submit for approval" });
    await expect(submitForApprovalActions).toHaveCount(2);
    const submitApprovalResponsePromise = buyerPage.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith(`/purchase-orders/${poId}/submit-approval`),
    );
    await submitForApprovalActions.last().click();
    const submitApprovalResponse = await submitApprovalResponsePromise;
    expect(submitApprovalResponse.status(), await submitApprovalResponse.text()).toBe(200);
    const submitted = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${poId}`);
    expect(submitted.response.status()).toBe(200);
    expect((submitted.data.status ?? submitted.data.purchaseOrder?.status)).toBe("PENDING_APPROVAL");

    // Rejection returns the unsent PO to draft with the review reason retained.
    const rejectActions = buyerPage.getByRole("button", { name: "Reject", exact: true });
    await expect(rejectActions.last()).toBeVisible();
    await rejectActions.last().click();
    const rejectDialog = buyerPage.getByRole("dialog").filter({ hasText: "Reject this purchase order?" });
    await expect(rejectDialog).toBeVisible();
    const rejectionReason = "Synthetic review found a line item that needs correction";
    await rejectDialog.getByPlaceholder("Reason for rejecting this PO").fill(rejectionReason);
    const rejectResponsePromise = buyerPage.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/purchase-orders/${poId}/reject`),
    );
    await rejectDialog.getByRole("button", { name: "Reject and return to draft" }).click();
    const rejectResponse = await rejectResponsePromise;
    expect(rejectResponse.status(), await rejectResponse.text()).toBe(200);
    const rejected = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${poId}`);
    expect(rejected.response.status()).toBe(200);
    expect((rejected.data.status ?? rejected.data.purchaseOrder?.status)).toBe("DRAFT");
    expect(JSON.stringify(rejected.data)).toContain(rejectionReason);

    const resubmitActions = buyerPage.getByRole("button", { name: "Submit for approval" });
    await expect(resubmitActions.last()).toBeVisible();
    const resubmitResponsePromise = buyerPage.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/purchase-orders/${poId}/submit-approval`),
    );
    await resubmitActions.last().click();
    const resubmitResponse = await resubmitResponsePromise;
    expect(resubmitResponse.status(), await resubmitResponse.text()).toBe(200);
    const resubmitted = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${poId}`);
    expect(resubmitted.response.status()).toBe(200);
    expect((resubmitted.data.status ?? resubmitted.data.purchaseOrder?.status)).toBe("PENDING_APPROVAL");

    const approveActions = buyerPage.getByRole("button", { name: "Approve", exact: true });
    await expect(approveActions).toHaveCount(2);
    await expect(approveActions.last()).toBeVisible();
    await approveActions.last().click();
    await expect(buyerPage.getByText("Purchase order approved")).toBeVisible({ timeout: 20_000 });
    const approved = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${poId}`);
    expect(approved.response.status()).toBe(200);
    expect((approved.data.status ?? approved.data.purchaseOrder?.status)).toBe("APPROVED");

    const unacknowledgedOverBudgetIssue = await api(
      buyerPage,
      buyerToken,
      "POST",
      `/bid/purchase-orders/${poId}/issue`,
      { confirm: true, budget: { deduct: true } },
    );
    expect(unacknowledgedOverBudgetIssue.response.status(), JSON.stringify(unacknowledgedOverBudgetIssue.payload)).toBe(400);
    expect(JSON.stringify(unacknowledgedOverBudgetIssue.payload)).toContain("exceeds available budget");

    await buyerPage.goto(`/buyer/purchase-orders/${poId}`);
    const sendActions = buyerPage.getByRole("button", { name: "Send to vendor" });
    await expect(sendActions).toHaveCount(2);
    await expect(sendActions.last()).toBeVisible();
    const budgetPreviewResponsePromise = buyerPage.waitForResponse((response) =>
      new URL(response.url()).pathname.endsWith(`/purchase-orders/${poId}/budget-preview`),
    );
    await sendActions.last().click();
    const budgetPreviewResponse = await budgetPreviewResponsePromise;
    const budgetPreviewBody = await budgetPreviewResponse.text();
    expect(budgetPreviewResponse.status(), budgetPreviewBody).toBe(200);
    const sendDialog = buyerPage.locator(".ant-modal:visible").filter({ hasText: "Send purchase order to vendor?" });
    await expect(sendDialog).toHaveCount(1);
    await expect(sendDialog.getByText("Ready to send", { exact: true })).toBeVisible();
    const overBudgetAcknowledgement = sendDialog.getByRole("checkbox", { name: /I acknowledge this exceeds the available budget/ });
    const confirmAndSend = sendDialog.getByRole("button", { name: "Confirm and send" });
    await expect(overBudgetAcknowledgement).toBeVisible();
    await expect(confirmAndSend).toBeDisabled();
    await overBudgetAcknowledgement.check();
    await expect(confirmAndSend).toBeEnabled();
    await confirmAndSend.click();
    await expect(buyerPage.getByText("Purchase order sent")).toBeVisible({ timeout: 20_000 });
    await expect(buyerPage.getByText(/Email notification is queued for delivery/i)).toBeVisible();
    const issued = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${poId}`);
    expect(issued.response.status()).toBe(200);
    expect((issued.data.status ?? issued.data.purchaseOrder?.status)).toBe("ISSUED");

    const pdfResponse = await buyerPage.request.get(`${apiBase}/bid/purchase-orders/${poId}/export/pdf`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    expect(pdfResponse.status(), await pdfResponse.text()).toBe(200);
    expect(pdfResponse.headers()["content-type"]).toContain("application/pdf");
    expect(pdfResponse.headers()["content-disposition"]).toMatch(/attachment; filename=.*\.pdf/i);
    const pdfBytes = await pdfResponse.body();
    expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdfBytes.length).toBeGreaterThan(1000);

    const supportingFileName = `synthetic-po-supporting-file-${Date.now()}.pdf`;
    await expect(buyerPage.getByText("Drop a supporting file here or click to upload", { exact: true })).toBeVisible();
    const uploadResponsePromise = buyerPage.waitForResponse((response) => {
      const url = new URL(response.url());
      return response.request().method() === "POST" && url.pathname.endsWith("/upload") && url.searchParams.get("entity") === "po";
    });
    const addDocumentResponsePromise = buyerPage.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/purchase-orders/${poId}/documents`),
    );
    await buyerPage.locator('input[type="file"]').last().setInputFiles({
      name: supportingFileName,
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4\n% synthetic PO annexure\n%%EOF\n"),
    });
    const [uploadResponse, addDocumentResponse] = await Promise.all([uploadResponsePromise, addDocumentResponsePromise]);
    const uploadPayload = await uploadResponse.json();
    expect(uploadResponse.status(), JSON.stringify(uploadPayload)).toBe(200);
    expect(uploadPayload.url).toMatch(/^\/uploads\/po\//);
    const addedDocumentPayload = await addDocumentResponse.json();
    expect(addDocumentResponse.status(), JSON.stringify(addedDocumentPayload)).toBe(201);
    const addedDocument = addedDocumentPayload.data?.document ?? addedDocumentPayload.data ?? addedDocumentPayload;
    expect(addedDocument.id).toBeTruthy();
    expect(addedDocument.documentType).toBe("Other");
    expect(addedDocument.displayName).toBe(supportingFileName);
    await expect(buyerPage.getByText(supportingFileName, { exact: true })).toBeVisible();

    const documentRow = buyerPage.getByRole("row").filter({ hasText: supportingFileName });
    const vendorPackSwitch = documentRow.getByRole("switch");
    await expect(vendorPackSwitch).not.toBeChecked();
    const vendorPoWithDocument = await api(buyerPage, vendorWorkflowToken, "GET", `/bid/purchase-orders/${poId}`);
    expect(vendorPoWithDocument.response.status(), JSON.stringify(vendorPoWithDocument.payload)).toBe(200);
    expect(JSON.stringify(vendorPoWithDocument.payload)).not.toContain(supportingFileName);

    const togglePackVisibility = async (visible) => {
      if (await vendorPackSwitch.isChecked() === visible) return;
      const updateResponsePromise = buyerPage.waitForResponse((response) =>
        response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith(`/purchase-orders/${poId}/documents/${addedDocument.id}`),
      );
      await vendorPackSwitch.click();
      const updateResponse = await updateResponsePromise;
      expect(updateResponse.status(), await updateResponse.text()).toBe(200);
      if (visible) await expect(vendorPackSwitch).toBeChecked();
      else await expect(vendorPackSwitch).not.toBeChecked();
      const buyerPo = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${poId}`);
      const buyerPoData = buyerPo.data.purchaseOrder ?? buyerPo.data;
      expect(buyerPoData.documents.find((document) => document.id === addedDocument.id)?.sendToVendor).toBe(visible);
      const vendorPo = await api(buyerPage, vendorWorkflowToken, "GET", `/bid/purchase-orders/${poId}`);
      expect(vendorPo.response.status(), JSON.stringify(vendorPo.payload)).toBe(200);
      if (visible) expect(JSON.stringify(vendorPo.payload)).toContain(supportingFileName);
      else expect(JSON.stringify(vendorPo.payload)).not.toContain(supportingFileName);
    };
    await togglePackVisibility(true);
    await togglePackVisibility(false);

    const deleteDocumentResponsePromise = buyerPage.waitForResponse(
      (response) => response.request().method() === "DELETE" && new URL(response.url()).pathname.endsWith(`/purchase-orders/${poId}/documents/${addedDocument.id}`),
      { timeout: 30_000 },
    );
    await documentRow.getByRole("button", { name: /Delete/ }).click();
    const deleteDocumentDialog = buyerPage.getByRole("dialog").filter({ hasText: "Delete this file?" });
    await expect(deleteDocumentDialog).toBeVisible();
    await deleteDocumentDialog.getByRole("button", { name: "Delete", exact: true }).click();
    const deleteDocumentResponse = await deleteDocumentResponsePromise;
    expect(deleteDocumentResponse.status(), await deleteDocumentResponse.text()).toBe(200);
    await expect(buyerPage.getByText(supportingFileName, { exact: true })).toHaveCount(0);
    const vendorPoAfterDelete = await api(buyerPage, vendorWorkflowToken, "GET", `/bid/purchase-orders/${poId}`);
    expect(JSON.stringify(vendorPoAfterDelete.payload)).not.toContain(supportingFileName);

    const createRevision = buyerPage.getByRole("button", { name: "Create revision", exact: true });
    await expect(createRevision).toBeVisible();
    await createRevision.click();
    const revisionDialog = buyerPage.getByRole("dialog").filter({ hasText: "Create a PO revision?" });
    await expect(revisionDialog).toBeVisible();
    const amendmentReason = "Synthetic buyer revision clarifies the delivery schedule";
    await revisionDialog.getByPlaceholder("Reason for amendment").fill(amendmentReason);
    const amendmentResponsePromise = buyerPage.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/purchase-orders/${poId}/amend`),
    );
    await revisionDialog.getByRole("button", { name: "Create revision", exact: true }).click();
    const amendmentResponse = await amendmentResponsePromise;
    expect(amendmentResponse.status(), await amendmentResponse.text()).toBe(201);
    await expect(buyerPage).toHaveURL(/\/buyer\/purchase-orders\/[0-9a-f-]+$/i);
    const revisionId = new URL(buyerPage.url()).pathname.split("/").at(-1);
    expect(revisionId).toBeTruthy();
    expect(revisionId).not.toBe(poId);
    const revision = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${revisionId}`);
    expect(revision.response.status()).toBe(200);
    const revisionData = revision.data.purchaseOrder ?? revision.data;
    expect(revisionData).toMatchObject({ status: "DRAFT", parentPoId: poId, revisionNumber: 2, amendmentReason });
    const originalAfterAmendment = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${poId}`);
    expect(originalAfterAmendment.response.status()).toBe(200);
    expect((originalAfterAmendment.data.status ?? originalAfterAmendment.data.purchaseOrder?.status)).toBe("ISSUED");

    const cancelRevision = buyerPage.getByRole("button", { name: "Cancel PO", exact: true });
    await expect(cancelRevision).toBeVisible();
    await cancelRevision.click();
    const cancelDialog = buyerPage.getByRole("dialog").filter({ hasText: "Cancel this purchase order?" });
    await expect(cancelDialog).toBeVisible();
    const cancelRevisionResponsePromise = buyerPage.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/purchase-orders/${revisionId}/cancel`),
    );
    await cancelDialog.getByRole("button", { name: "Cancel PO", exact: true }).click();
    const cancelRevisionResponse = await cancelRevisionResponsePromise;
    expect(cancelRevisionResponse.status(), await cancelRevisionResponse.text()).toBe(200);
    const cancelledRevision = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${revisionId}`);
    expect(cancelledRevision.response.status()).toBe(200);
    expect((cancelledRevision.data.status ?? cancelledRevision.data.purchaseOrder?.status)).toBe("CANCELLED");
    const repeatedRevisionCancel = await api(buyerPage, buyerToken, "POST", `/bid/purchase-orders/${revisionId}/cancel`, {});
    expect(repeatedRevisionCancel.response.status()).toBe(400);

    issuedWorkflow = {
      poId,
      revisionId,
      ...awardedWorkflow,
    };
  } finally {
    await buyerContext.close();
  }
});

test("Vendor sees, acknowledges, and receives notification for the persisted issued PO", async ({ browser }) => {
  expect(issuedWorkflow?.poId, "the preceding UI lifecycle must have persisted an issued PO").toBeTruthy();
  const vendorContext = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, storageState: vendorStorageState });
  const vendorPage = await vendorContext.newPage();
  try {
    const vendorToken = vendorWorkflowToken;
    expect(vendorToken).toBeTruthy();
    const vendorPos = await api(vendorPage, vendorToken, "GET", "/bid/vendor/purchase-orders");
    expect(vendorPos.response.status()).toBe(200);
    expect(JSON.stringify(vendorPos.payload)).toContain(issuedWorkflow.poId);
    expect(JSON.stringify(vendorPos.payload)).toContain("ISSUED");
    const vendorPoRows = Array.isArray(vendorPos.data)
      ? vendorPos.data
      : vendorPos.data?.data ?? vendorPos.data?.purchaseOrders ?? [];
    const listedPo = vendorPoRows.find((row) => row.id === issuedWorkflow.poId);
    expect(listedPo?.poCode, "Vendor PO list API should return the issued order").toBeTruthy();
    await vendorPage.goto("/vendor/purchase-orders");
    await expect(vendorPage.getByRole("heading", { name: "Purchase orders" })).toBeVisible();
    const vendorPoRow = vendorPage.getByRole("row").filter({ hasText: listedPo.poCode });
    await expect(vendorPoRow).toBeVisible({ timeout: 30_000 });
    await expect(vendorPoRow).toContainText(/Sent/i);
    await vendorPoRow.getByRole("button", { name: "View" }).click();
    await expect(vendorPage).toHaveURL(new RegExp(`/vendor/purchase-orders/${issuedWorkflow.poId}$`));
    await expect(vendorPage.getByRole("button", { name: "Acknowledge order" })).toBeVisible();
    await vendorPage.getByRole("button", { name: "Acknowledge order" }).click();
    await expect(vendorPage.getByText(/Purchase order acknowledged/i)).toBeVisible({ timeout: 20_000 });
    const acknowledged = await api(vendorPage, vendorToken, "GET", `/bid/purchase-orders/${issuedWorkflow.poId}`);
    expect(acknowledged.response.ok(), JSON.stringify(acknowledged.payload)).toBeTruthy();
    expect((acknowledged.data.status ?? acknowledged.data.purchaseOrder?.status)).toBe("ACKNOWLEDGED");
    await vendorPage.goto("/vendor/purchase-orders");
    await expect(vendorPage.getByRole("row").filter({ hasText: listedPo.poCode })).toContainText(/Acknowledged/i);
    await vendorPage.screenshot({ path: path.join("test-results/phase2b-evidence", "vendor-po-acknowledged.png"), fullPage: true });

    const audit = await api(vendorPage, buyerWorkflowToken, "GET", `/bid/rfqs/${issuedWorkflow.rfqId}/audit-logs`);
    expect(audit.response.status()).toBe(200);
    expect(JSON.stringify(audit.payload)).toMatch(/Rfq|Quotation|PurchaseOrder|Negotiation/);
    const notifications = await api(vendorPage, vendorToken, "GET", "/bid/notifications?limit=50");
    expect(notifications.response.status()).toBe(200);
    expect(JSON.stringify(notifications.payload)).toContain(issuedWorkflow.poId);
  } finally {
    await vendorContext.close();
  }
});

test("Vendor can update profile, review analytics, use settings, and access help on mobile", async ({ browser }) => {
  test.setTimeout(150_000);
  expect(issuedWorkflow?.poId, "the preceding workflow must have persisted a vendor PO").toBeTruthy();
  const vendorContext = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL, storageState: vendorStorageState });
  const vendorPage = await vendorContext.newPage();
  try {
    const vendorToken = vendorWorkflowToken;
    expect(vendorToken).toBeTruthy();

    const before = await api(vendorPage, vendorToken, "GET", "/bid/vendor/profile");
    expect(before.response.status(), JSON.stringify(before.payload)).toBe(200);
    const profile = before.data.profile ?? before.data;
    expect(profile.id).toBeTruthy();
    const description = `Synthetic vendor profile QA ${Date.now()}`;
    await vendorPage.goto("/vendor/profile");
    await expect(vendorPage.getByRole("heading", { name: "Company Profile" })).toBeVisible();
    await vendorPage.getByLabel("Company description").fill(description);
    await vendorPage.getByLabel("Primary contact number").fill("+919876543210");
    await vendorPage.getByLabel("City").first().fill("Bengaluru");
    await vendorPage.getByLabel("Address line 1").first().fill("Synthetic QA address");
    await vendorPage.getByLabel("Name", { exact: true }).first().fill("Synthetic Vendor Contact");
    const [profileUpdate] = await Promise.all([
      vendorPage.waitForResponse((response) =>
        response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith("/bid/vendor/profile"),
      { timeout: 30_000 }),
      vendorPage.getByRole("button", { name: "Save profile" }).click(),
    ]);
    expect(profileUpdate.status(), await profileUpdate.text()).toBe(200);
    const after = await api(vendorPage, vendorToken, "GET", "/bid/vendor/profile");
    expect(after.response.status(), JSON.stringify(after.payload)).toBe(200);
    expect((after.data.profile ?? after.data).description).toBe(description);
    await vendorPage.reload();
    await expect(vendorPage.getByLabel("Company description")).toHaveValue(description);

    const reportResponse = await api(vendorPage, vendorToken, "GET", "/bid/reports/vendor");
    expect(reportResponse.response.status(), JSON.stringify(reportResponse.payload)).toBe(200);
    const kpis = reportResponse.data.executive?.kpis;
    expect(kpis?.rfqsInvited).toBeGreaterThanOrEqual(1);
    expect(kpis?.rfqsParticipated).toBeGreaterThanOrEqual(1);
    expect(kpis?.rfqsWon).toBeGreaterThanOrEqual(1);
    const reportExport = await vendorPage.request.get(`${apiBase}/bid/reports/vendor/export`, {
      headers: { Authorization: `Bearer ${vendorToken}` },
    });
    expect(reportExport.status()).toBe(200);
    expect(reportExport.headers()["content-type"]).toContain("spreadsheetml.sheet");
    expect(reportExport.headers()["content-disposition"]).toMatch(/\.xlsx/i);
    const workbook = Buffer.from(await reportExport.body());
    expect(workbook.subarray(0, 2).toString()).toBe("PK");
    expect(workbook.byteLength).toBeGreaterThan(1000);
    await vendorPage.goto("/vendor/reports");
    await expect(vendorPage.getByRole("heading", { name: "Vendor Analytics Center" })).toBeVisible();
    await expect(vendorPage.getByText("RFQs Invited", { exact: true })).toBeVisible();
    const invitedKpi = vendorPage.locator(".ant-card").filter({ hasText: "RFQs Invited" }).first();
    await expect(invitedKpi).toContainText(String(kpis.rfqsInvited));

    await vendorPage.goto("/vendor/settings?tab=security");
    await expect(vendorPage.getByRole("heading", { name: "Settings" })).toBeVisible();
    await expect(vendorPage.getByRole("tab", { name: "Security" })).toHaveAttribute("aria-selected", "true");
    await expect(vendorPage.getByLabel("Current Password")).toBeVisible();
    await vendorPage.getByLabel("New Password").fill("Synthetic-New-Password-123!");
    await vendorPage.getByLabel("Confirm Password").fill("Synthetic-Different-Password-123!");
    await vendorPage.getByRole("button", { name: "Update Password" }).click();
    await expect(vendorPage.getByText("Passwords do not match", { exact: true })).toBeVisible();

    const helpSupportTab = vendorPage.getByRole("tab", { name: "Help & support" });
    await helpSupportTab.focus();
    await vendorPage.keyboard.press("Enter");
    await expect(helpSupportTab).toHaveAttribute("aria-selected", "true");
    await expect(vendorPage.getByRole("heading", { name: "YouTube Videos" })).toBeVisible();
    await helpSupportTab.hover();
    await vendorPage.getByRole("button", { name: "FAQ", exact: true }).click();
    await expect(vendorPage.getByRole("heading", { name: "Frequently Asked Questions" })).toBeVisible();
    const mfaQuestion = "How do I enable Two-Factor Authentication (MFA)?";
    await vendorPage.getByPlaceholder("Search FAQs").fill("Two-Factor Authentication");
    await expect(vendorPage.getByText(mfaQuestion, { exact: true })).toBeVisible();
    await vendorPage.getByText(mfaQuestion, { exact: true }).click();
    await expect(vendorPage.getByText(/backup codes for your account/)).toBeVisible();
    await helpSupportTab.hover();
    await vendorPage.getByRole("button", { name: "Talk to an Expert", exact: true }).click();
    await expect(vendorPage.getByRole("heading", { name: "Talk to an Expert" })).toBeVisible();
    await expect(vendorPage.getByRole("link", { name: /Email support/ })).toHaveAttribute("href", /^mailto:/);

    await vendorPage.setViewportSize({ width: 375, height: 812 });
    await vendorPage.goto("/vendor/help");
    await expect(vendorPage.getByRole("heading", { name: "Help & Guidelines" })).toBeVisible();
    const mobileWidth = await vendorPage.evaluate(() => document.documentElement.scrollWidth);
    expect(mobileWidth).toBeLessThanOrEqual(375);
  } finally {
    await vendorContext.close();
  }
});

test("Budget transaction reads reflect PO commit and delivery spend with working filters", async ({ browser }) => {
  test.setTimeout(120_000);
  expect(issuedWorkflow?.poId, "the preceding isolated PO workflow must have issued a PO").toBeTruthy();
  expect(issuedWorkflow?.budgetId, "the preceding RFQ workflow must have created a budget").toBeTruthy();
  const buyerPage = await browser.newPage();
  const foreignPage = await browser.newPage();
  const token = buyerWorkflowToken;
  try {
    const delivered = await api(buyerPage, token, "POST", `/bid/purchase-orders/${issuedWorkflow.poId}/deliver`, {
      budget: { finalizeSpend: true, note: "Synthetic ledger E2E delivery" },
    });
    expect(delivered.response.status(), JSON.stringify(delivered.payload)).toBe(200);

    const listTransactions = async (query) => api(
      buyerPage,
      token,
      "GET",
      `/bid/budgets/transactions?${query}`,
    );
    const byPo = await listTransactions(`purchaseOrderId=${issuedWorkflow.poId}`);
    expect(byPo.response.status(), JSON.stringify(byPo.payload)).toBe(200);
    expect(Array.isArray(byPo.data)).toBe(true);
    expect(byPo.data.map((row) => row.type).sort()).toEqual(["COMMIT", "SPEND"]);
    expect(byPo.data.every((row) => row.purchaseOrderId === issuedWorkflow.poId)).toBe(true);
    expect(byPo.data.every((row) => row.department.toLowerCase() === issuedWorkflow.department.toLowerCase())).toBe(true);

    const foreignToken = await login(
      foreignPage,
      issuedWorkflow.foreignBuyer,
      "buyer",
      issuedWorkflow.foreignOrganizationSlug,
    );
    const foreignVendorStamp = String(Date.now());
    const foreignVendorName = `Synthetic Foreign Vendor ${foreignVendorStamp.slice(-7)}`;
    const foreignVendorEmail = `synthetic-foreign-vendor-${foreignVendorStamp}@example.invalid`;
    const foreignVendor = await api(foreignPage, foreignToken, "POST", "/bid/vendors", {
      name: foreignVendorName,
      legalName: `${foreignVendorName} Private Limited`,
      gst: `29AABCU${foreignVendorStamp.slice(-5, -1)}R1Z${foreignVendorStamp.slice(-1)}`,
      pan: `AABCU${foreignVendorStamp.slice(-5, -1)}R`,
      category: "Office Supplies",
      categories: ["Office Supplies"],
      contactPerson: "Synthetic Foreign Contact",
      email: foreignVendorEmail,
      phone: "9876543210",
      location: "Kochi",
      address: "1 Synthetic Foreign Road",
    });
    expect(foreignVendor.response.status(), JSON.stringify(foreignVendor.payload)).toBe(201);

    const vendorExport = await buyerPage.request.get(`${apiBase}/bid/vendors/export`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(vendorExport.status()).toBe(200);
    expect(vendorExport.headers()["content-type"]).toContain("spreadsheetml.sheet");
    const exportedWorkbook = new ExcelJS.Workbook();
    await exportedWorkbook.xlsx.load(Buffer.from(await vendorExport.body()));
    const exportedVendors = exportedWorkbook.getWorksheet("Vendors");
    expect(exportedVendors).toBeTruthy();
    const exportHeaders = exportedVendors.getRow(1).values.slice(1).map((value) => String(value ?? ""));
    const exportEmailColumn = exportHeaders.indexOf("Email") + 1;
    expect(exportEmailColumn).toBeGreaterThan(0);
    const exportedEmails = exportedVendors
      .getRows(2, Math.max(0, exportedVendors.rowCount - 1))
      .map((row) => row.getCell(exportEmailColumn).text);
    expect(exportedEmails).toContain(issuedWorkflow.vendor.email);
    expect(exportedEmails).not.toContain(foreignVendorEmail);

    const foreignRead = await api(
      foreignPage,
      foreignToken,
      "GET",
      `/bid/budgets/transactions?purchaseOrderId=${issuedWorkflow.poId}`,
    );
    expect(foreignRead.response.status(), JSON.stringify(foreignRead.payload)).toBe(200);
    expect(foreignRead.data).toHaveLength(0);
    const foreignBudgetList = await api(foreignPage, foreignToken, "GET", "/bid/budgets");
    expect(foreignBudgetList.response.status()).toBe(200);
    expect(JSON.stringify(foreignBudgetList.payload)).not.toContain(issuedWorkflow.budgetId);
    const foreignBudgetSummary = await api(foreignPage, foreignToken, "GET", `/bid/budgets/${issuedWorkflow.budgetId}/summary`);
    expect(foreignBudgetSummary.response.status(), JSON.stringify(foreignBudgetSummary.payload)).toBe(404);
    const foreignBudgetUpdate = await api(foreignPage, foreignToken, "PATCH", `/bid/budgets/${issuedWorkflow.budgetId}`, {
      department: issuedWorkflow.department,
      year: issuedWorkflow.budgetYear,
      includeMonth: false,
      currency: "INR",
      yearLines: [{ category: issuedWorkflow.category, amount: 777 }],
    });
    expect(foreignBudgetUpdate.response.status(), JSON.stringify(foreignBudgetUpdate.payload)).toBe(404);
    const foreignBudgetDelete = await api(
      foreignPage,
      foreignToken,
      "DELETE",
      `/bid/budgets/${issuedWorkflow.budgetId}`,
    );
    expect(foreignBudgetDelete.response.status(), JSON.stringify(foreignBudgetDelete.payload)).toBe(404);

    const byDepartmentAndYear = await listTransactions(
      `department=${encodeURIComponent(issuedWorkflow.department)}&year=${issuedWorkflow.budgetYear}&limit=2`,
    );
    expect(byDepartmentAndYear.response.status(), JSON.stringify(byDepartmentAndYear.payload)).toBe(200);
    expect(byDepartmentAndYear.data.filter((row) => row.purchaseOrderId === issuedWorkflow.poId)).toHaveLength(2);

    const limited = await listTransactions(`purchaseOrderId=${issuedWorkflow.poId}&limit=1`);
    expect(limited.response.status(), JSON.stringify(limited.payload)).toBe(200);
    expect(limited.data).toHaveLength(1);
    const wrongDepartment = await listTransactions(
      `purchaseOrderId=${issuedWorkflow.poId}&department=${encodeURIComponent(`${issuedWorkflow.department} unrelated`)}`,
    );
    expect(wrongDepartment.response.status()).toBe(200);
    expect(wrongDepartment.data).toHaveLength(0);
    const wrongYear = await listTransactions(`purchaseOrderId=${issuedWorkflow.poId}&year=${issuedWorkflow.budgetYear - 1}`);
    expect(wrongYear.response.status()).toBe(200);
    expect(wrongYear.data).toHaveLength(0);
    expect((await listTransactions(`purchaseOrderId=${issuedWorkflow.poId}&limit=0`)).response.status()).toBe(400);
    expect((await listTransactions(`purchaseOrderId=${issuedWorkflow.poId}&limit=201`)).response.status()).toBe(400);

    const summary = await api(buyerPage, token, "GET", `/bid/budgets/${issuedWorkflow.budgetId}/summary`);
    expect(summary.response.status(), JSON.stringify(summary.payload)).toBe(200);
    expect(summary.data.transactions.map((row) => row.type).sort()).toEqual(["COMMIT", "SPEND"]);

    const repeatedDelivery = await api(buyerPage, token, "POST", `/bid/purchase-orders/${issuedWorkflow.poId}/deliver`, {
      budget: { finalizeSpend: true, note: "Synthetic repeated delivery E2E" },
    });
    expect(repeatedDelivery.response.status(), JSON.stringify(repeatedDelivery.payload)).toBe(200);
    const afterRepeat = await listTransactions(`purchaseOrderId=${issuedWorkflow.poId}`);
    expect(afterRepeat.data.map((row) => row.type).sort()).toEqual(["COMMIT", "SPEND"]);
  } finally {
    await Promise.all([buyerPage, foreignPage].map((target) => target.close()));
  }
});

test("RFQ write, quote, role, assignment, and tenant boundaries reject unauthorized access", async ({ browser }) => {
  const fixtureIndex = Number(process.env.PHASE19_FIXTURE_INDEX ?? 0);
  const procurement = fixtures.phase19ProcurementRuns?.[fixtureIndex] ?? fixtures.phase18Procurement;
  const buyerPage = await browser.newPage();
  const staffPage = await browser.newPage();
  const otherVendorPage = await browser.newPage();
  const foreignBuyerPage = await browser.newPage();
  try {
    const buyerToken = await login(buyerPage, procurement.buyer, "buyer", procurement.organization.slug);
    const invalid = await api(buyerPage, buyerToken, "POST", "/bid/rfqs", { title: "x" });
    expect(invalid.response.status()).toBe(400);
    const options = await api(buyerPage, buyerToken, "GET", "/bid/options/rfq-form");
    expect(options.response.status()).toBe(200);
    const department = options.data.departments?.[0]?.value ?? options.data.departments?.[0]?.label ?? options.data.departments?.[0];
    const category = options.data.departmentCategories?.[department]?.[0];
    expect(department).toBeTruthy();
    expect(category).toBeTruthy();
    const created = await api(buyerPage, buyerToken, "POST", "/bid/rfqs", {
      title: `Phase 18 access-control E2E ${new Date().toISOString()}`,
      category,
      requestingDept: department,
      currency: "INR",
      submissionDeadline: new Date(Date.now() + 86_400_000).toISOString(),
      rfqType: "PRIVATE",
      vendorSelectionMode: "SPECIFIC",
      invitedVendorIds: [procurement.vendor.id],
      description: "Synthetic access-control RFQ for isolated role checks.",
      expectedDelivery: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      allowNegotiations: true,
      budgetAmount: 1000,
      lineItems: [{ lineCode: "P18-SEC", name: "Access control test item", quantity: 1, uom: "Each" }],
    });
    expect([200, 201]).toContain(created.response.status());
    const rfqId = created.data.id ?? created.data.rfq?.id;
    expect(rfqId).toBeTruthy();
    const before = await api(buyerPage, buyerToken, "GET", `/bid/rfqs/${rfqId}`);
    expect(before.response.status()).toBe(200);
    const original = before.data.rfq ?? before.data;
    expect(original.organizationId).toBe(procurement.organization.id);
    const massAssignment = await api(buyerPage, buyerToken, "PATCH", `/bid/rfqs/${rfqId}`, {
      title: original.title,
      organizationId: procurement.foreignOrganization.id,
      createdById: "00000000-0000-7000-8000-000000000000",
      status: "CANCELLED",
      awardedVendorId: procurement.vendor.id,
    });
    expect([200, 400, 422]).toContain(massAssignment.response.status());
    const after = await api(buyerPage, buyerToken, "GET", `/bid/rfqs/${rfqId}`);
    expect(after.response.status()).toBe(200);
    const unchanged = after.data.rfq ?? after.data;
    expect(unchanged.organizationId).toBe(procurement.organization.id);
    expect(unchanged.createdById).toBe(original.createdById);
    expect(unchanged.status).toBe(original.status);
    expect(unchanged.awardedVendorId ?? null).toBeNull();

    const staffToken = await login(staffPage, procurement.buyerStaff, "buyer", procurement.organization.slug);
    const staffPo = await api(staffPage, staffToken, "POST", `/bid/rfqs/${rfqId}/purchase-orders`, {});
    expect(staffPo.response.status()).toBe(403);
    const otherVendorToken = await login(otherVendorPage, procurement.otherVendor, "vendor", procurement.organization.slug);
    const privateRead = await api(otherVendorPage, otherVendorToken, "GET", `/bid/rfqs/${rfqId}`);
    expect([403, 404]).toContain(privateRead.response.status());
    const unauthorizedQuote = await api(otherVendorPage, otherVendorToken, "POST", `/bid/rfqs/${rfqId}/quotations`, {
      asDraft: false,
      lines: [{ rfqLineItemId: original.lineItems?.[0]?.id, quantity: 1, unitPrice: 10, gstPercent: 18, freightAmount: 0, warrantyMonths: 1 }],
      deliveryLeadDays: 1,
      paymentTerms: "Net 30 days",
      quoteValidUntil: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      isTechnicallyCompliant: true,
    });
    expect([403, 404]).toContain(unauthorizedQuote.response.status());
    const foreignBuyerToken = await login(foreignBuyerPage, procurement.foreignBuyer, "buyer", procurement.foreignOrganization.slug);
    const foreignRead = await api(foreignBuyerPage, foreignBuyerToken, "GET", `/bid/rfqs/${rfqId}`);
    expect(foreignRead.response.status()).toBe(404);
    const ownAuditHistory = await api(buyerPage, buyerToken, "GET", `/bid/rfqs/${rfqId}/audit-logs`);
    expect(ownAuditHistory.response.status()).toBe(200);
    const foreignAuditHistory = await api(foreignBuyerPage, foreignBuyerToken, "GET", `/bid/rfqs/${rfqId}/audit-logs`);
    expect(foreignAuditHistory.response.status()).toBe(404);
    const foreignWrite = await api(foreignBuyerPage, foreignBuyerToken, "PATCH", `/bid/rfqs/${rfqId}`, { title: "Unauthorized tenant edit" });
    expect([403, 404]).toContain(foreignWrite.response.status());
    const foreignPublish = await api(foreignBuyerPage, foreignBuyerToken, "POST", `/bid/rfqs/${rfqId}/publish`, {});
    expect([403, 404]).toContain(foreignPublish.response.status());
    const quotes = await api(buyerPage, buyerToken, "GET", `/bid/rfqs/${rfqId}/quotations`);
    expect(quotes.response.status()).toBe(200);
    expect(quotes.data).toHaveLength(0);
  } finally {
    await Promise.all([buyerPage, staffPage, otherVendorPage, foreignBuyerPage].map((page) => page.close()));
  }
});

test("Buyer can publish and cancel a separate synthetic RFQ", async ({ page }) => {
  const fixtureIndex = Number(process.env.PHASE19_FIXTURE_INDEX ?? 0);
  const procurement = fixtures.phase19ProcurementRuns?.[fixtureIndex] ?? fixtures.phase18Procurement;
  const buyerToken = buyerWorkflowToken;
  expect(buyerToken).toBeTruthy();
  const options = await api(page, buyerToken, "GET", "/bid/options/rfq-form");
  expect(options.response.status()).toBe(200);
  const department = options.data.departments?.[0]?.value ?? options.data.departments?.[0]?.label ?? options.data.departments?.[0];
  const category = options.data.departmentCategories?.[department]?.[0];
  expect(department).toBeTruthy();
  expect(category).toBeTruthy();
  const created = await api(page, buyerToken, "POST", "/bid/rfqs", {
    title: `Phase 18 cancellation E2E ${new Date().toISOString()}`,
    category,
    requestingDept: department,
    currency: "INR",
    submissionDeadline: new Date(Date.now() + 86_400_000).toISOString(),
    rfqType: "PRIVATE",
    vendorSelectionMode: "SPECIFIC",
    invitedVendorIds: [procurement.vendor.id],
    budgetAmount: 1000,
    documentRequirements: [],
    lineItems: [{ lineCode: "P18-C", name: "Cancellation test item", quantity: 1, uom: "Each" }],
  });
  expect([200, 201]).toContain(created.response.status());
  const rfqId = created.data.id ?? created.data.rfq?.id;
  expect(rfqId).toBeTruthy();
  const published = await api(page, buyerToken, "POST", `/bid/rfqs/${rfqId}/publish`, {});
  expect(published.response.ok(), JSON.stringify(published.payload)).toBeTruthy();
  const cancellation = await api(page, buyerToken, "POST", `/bid/rfqs/${rfqId}/cancel`, { reason: "Synthetic cancellation-path verification." });
  expect(cancellation.response.ok(), JSON.stringify(cancellation.payload)).toBeTruthy();
  expect((cancellation.data.status ?? cancellation.data.rfq?.status)).toBe("CANCELLED");
});

test("Vendor can change its password and sign in with the updated credential", async ({ browser }) => {
  test.setTimeout(60_000);
  expect(awardedWorkflow?.vendor?.email).toBeTruthy();
  const account = awardedWorkflow.vendor;
  const newPassword = `SyntheticVendor${Date.now()}A1!`;
  const context = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL });
  const page = await context.newPage();
  try {
    await login(page, account, "vendor", awardedWorkflow.organizationSlug);
    await page.goto("/vendor/settings?tab=security");
    await page.getByLabel("Current Password").fill(account.password);
    await page.getByLabel("New Password").fill(newPassword);
    await page.getByLabel("Confirm Password").fill(newPassword);
    const changePasswordPromise = page.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/change-password"));
    await page.getByRole("button", { name: "Update Password" }).click();
    const changed = await changePasswordPromise;
    expect(changed.status(), await changed.text()).toBe(200);
    await expect(page.getByText("Password updated", { exact: true })).toBeVisible();
  } finally {
    await context.close();
  }

  const reauthenticatedContext = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL });
  const reauthenticatedPage = await reauthenticatedContext.newPage();
  try {
    const vendorToken = await login(
      reauthenticatedPage,
      { ...account, password: newPassword },
      "vendor",
      awardedWorkflow.organizationSlug,
    );
    await expect(reauthenticatedPage).toHaveURL(/\/vendor\//);

    await reauthenticatedPage.goto("/vendor/settings?tab=security");
    await expect(reauthenticatedPage.getByText("Two-Factor Authentication", { exact: true })).toBeVisible();
    const setupPromise = reauthenticatedPage.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/mfa/setup/init-session"));
    await reauthenticatedPage.getByRole("button", { name: "Set up authenticator app", exact: true }).click();
    const setupResponse = await setupPromise;
    expect(setupResponse.status(), await setupResponse.text()).toBe(200);
    const setup = (await setupResponse.json()).data;
    const confirmPromise = reauthenticatedPage.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/mfa/setup/confirm-session"));
    await reauthenticatedPage.getByLabel("Verification code").fill(await generateTotp({ secret: setup.manualSecret }));
    await reauthenticatedPage.getByRole("button", { name: "Verify and enable MFA", exact: true }).click();
    const confirmResponse = await confirmPromise;
    expect(confirmResponse.status(), await confirmResponse.text()).toBe(200);
    expect((await confirmResponse.json()).data.backupCodes).toHaveLength(10);
    await reauthenticatedPage.getByRole("button", { name: "I saved these codes", exact: true }).click();

    const enabledStatus = await api(reauthenticatedPage, vendorToken, "GET", "/auth/mfa/status");
    expect(enabledStatus.response.status(), JSON.stringify(enabledStatus.payload)).toBe(200);
    expect(enabledStatus.data).toMatchObject({ mfaEnabled: true, backupCodesRemaining: 10 });

    const disablePromise = reauthenticatedPage.waitForResponse((response) =>
      response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/mfa/disable"));
    await reauthenticatedPage.getByLabel("Current password", { exact: true }).fill(newPassword);
    await reauthenticatedPage.getByLabel("Authenticator code", { exact: true }).fill(await generateTotp({ secret: setup.manualSecret }));
    await reauthenticatedPage.getByRole("button", { name: "Disable MFA", exact: true }).click();
    const disableResponse = await disablePromise;
    expect(disableResponse.status(), await disableResponse.text()).toBe(200);
    const disabledStatus = await api(reauthenticatedPage, vendorToken, "GET", "/auth/mfa/status");
    expect(disabledStatus.response.status(), JSON.stringify(disabledStatus.payload)).toBe(200);
    expect(disabledStatus.data).toMatchObject({ mfaEnabled: false, backupCodesRemaining: 0 });
  } finally {
    await reauthenticatedContext.close();
  }
});
});
