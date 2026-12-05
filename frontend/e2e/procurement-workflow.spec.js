import { expect, test } from "@playwright/test";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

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
  test.setTimeout(150_000);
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
    const category = categoryList[0];
    expect(department).toBeTruthy();
    expect(category, JSON.stringify(optionData.departmentCategories)).toBeTruthy();

    const vendorSearch = await api(buyerPage, buyerToken, "GET", `/bid/options/vendors/search?search=${encodeURIComponent(procurement.vendor.code)}&page=1&limit=50`);
    expect(vendorSearch.response.status()).toBe(200);
    const vendor = findVendor(vendorSearch.payload, procurement.vendor.email, procurement.vendor.code);
    expect(vendor?.id, "synthetic vendor must resolve through the authorized vendor picker").toBeTruthy();

    const created = await api(buyerPage, buyerToken, "POST", "/bid/rfqs", {
      title: `Phase 18 procurement E2E ${new Date().toISOString()}`,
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

    const negotiation = await api(buyerPage, buyerToken, "POST", `/bid/rfqs/${rfqId}/negotiations`, { vendorId: vendor.id, openingMessage: "Please confirm delivery lead time for this synthetic RFQ." });
    expect([200, 201]).toContain(negotiation.response.status());
    const threadId = negotiation.data.id ?? negotiation.data.negotiation?.id;
    expect(threadId).toBeTruthy();
    const message = await api(vendorPage, vendorToken, "POST", `/bid/rfqs/${rfqId}/negotiations/${threadId}/messages`, { messageText: "Confirmed: four days." });
    expect(message.response.ok(), JSON.stringify(message.payload)).toBeTruthy();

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

    awardedWorkflow = {
      rfqId,
      vendor: procurement.vendor,
      vendorId: vendor.id,
      buyer: procurement.buyer,
      buyerApprover: procurement.buyerApprover,
      organizationSlug: procurement.organization.slug,
    };

    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  } finally {
    await Promise.all([buyerPage, vendorPage].filter(Boolean).map((page) => page.close()));
  }
});

test("Procurement Admin can self-approve an awarded PO under the configured policy and issue it", async ({ browser }) => {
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
    const approveActions = buyerPage.getByRole("button", { name: "Approve", exact: true });
    await expect(approveActions).toHaveCount(2);
    await expect(approveActions.last()).toBeVisible();
    await approveActions.last().click();
    await expect(buyerPage.getByText("Purchase order approved")).toBeVisible({ timeout: 20_000 });
    const approved = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${poId}`);
    expect(approved.response.status()).toBe(200);
    expect((approved.data.status ?? approved.data.purchaseOrder?.status)).toBe("APPROVED");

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
    await sendDialog.getByRole("button", { name: "Confirm and send" }).click();
    await expect(buyerPage.getByText("Purchase order sent")).toBeVisible({ timeout: 20_000 });
    await expect(buyerPage.getByText(/Email notification is queued for delivery/i)).toBeVisible();
    const issued = await api(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${poId}`);
    expect(issued.response.status()).toBe(200);
    expect((issued.data.status ?? issued.data.purchaseOrder?.status)).toBe("ISSUED");
    issuedWorkflow = {
      poId,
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
    await vendorPage.goto(`/vendor/purchase-orders/${issuedWorkflow.poId}`);
    await expect(vendorPage.getByRole("button", { name: "Acknowledge order" })).toBeVisible();
    await vendorPage.getByRole("button", { name: "Acknowledge order" }).click();
    await expect(vendorPage.getByText(/Purchase order acknowledged/i)).toBeVisible({ timeout: 20_000 });
    const acknowledged = await api(vendorPage, vendorToken, "GET", `/bid/purchase-orders/${issuedWorkflow.poId}`);
    expect(acknowledged.response.ok(), JSON.stringify(acknowledged.payload)).toBeTruthy();
    expect((acknowledged.data.status ?? acknowledged.data.purchaseOrder?.status)).toBe("ACKNOWLEDGED");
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
});
