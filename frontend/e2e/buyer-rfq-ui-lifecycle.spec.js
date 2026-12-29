import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const backendBase = process.env.BIDMI_E2E_BACKEND_URL?.replace(/\/$/, "");
if (!backendBase) throw new Error("BIDMI_E2E_BACKEND_URL is required for isolated RFQ UI E2E");
const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));

test("Buyer and Vendor complete RFQ through PO acknowledgement using authenticated UI", async ({ page, browser }, testInfo) => {
  test.setTimeout(300_000);
  const procurement = fixtures.phase19ProcurementRuns?.[Number(process.env.PHASE19_FIXTURE_INDEX ?? 0)] ?? fixtures.phase18Procurement;
  const vendorPage = await browser.newPage();
  const approverPage = await browser.newPage();
  const staffPage = await browser.newPage();
  const unrelatedVendorPage = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => { if (response.status() >= 500) errors.push(`${response.status()} ${new URL(response.url()).pathname}`); });

  await page.goto(`/auth/buyer-login/${procurement.organization.slug}`);
  const emailInput = page.getByPlaceholder("Email Address");
  const passwordInput = page.getByPlaceholder("Password");
  await expect(emailInput).toBeVisible();
  await expect(passwordInput).toBeVisible();
  await emailInput.fill(procurement.buyer.email);
  await passwordInput.fill(procurement.buyer.password);
  await page.getByRole("button", { name: "Sign In", exact: true }).click();
  await expect(page).toHaveURL(/\/buyer\/home/);

  await page.goto("/buyer/create-bid");
  await expect(page.getByRole("heading", { name: "Create Bid" })).toBeVisible();

  const title = `Phase 3D UI RFQ ${Date.now()}`;
  await page.getByLabel("RFQ Title").fill(title);
  await page.getByLabel("Description").fill("Synthetic UI-only RFQ lifecycle verification.");
  await page.getByLabel("Delivery Location").fill("Synthetic ship-to address for PO rendering verification");

  const dept = page.getByTestId("rfq-requesting-department");
  await expect(dept).toBeVisible();
  const departmentCombobox = dept.getByRole("combobox", { name: /Department/ });
  await expect(departmentCombobox).toBeVisible();
  const auth = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
  const optionsResponse = await page.request.get(`${backendBase}/api/v1/bid/options/rfq-form`, { headers: { Authorization: `Bearer ${auth}` } });
  expect(optionsResponse.status()).toBe(200);
  const optionsBody = await optionsResponse.json();
  const departments = optionsBody.data?.departments ?? optionsBody.departments ?? [];
  expect(departments.length, "the authenticated synthetic Buyer organization must expose a department option").toBeGreaterThan(0);
  const department = departments[0];
  const departmentLabel = department.label ?? department.value ?? String(department);
  await departmentCombobox.click();
  await departmentCombobox.fill(departmentLabel);
  // Ant Design's visible option has no accessible option role in the current
  // Select markup, so scope the observed visible item class by its exact text.
  const departmentOption = page.locator(".ant-select-item-option:visible").filter({ hasText: new RegExp(`^${departmentLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) });
  await expect(departmentOption).toBeVisible();
  await departmentOption.click();
  await expect(dept.locator(".ant-select-content")).toHaveAttribute("title", departmentLabel);
  const categoryValues = optionsBody.data?.departmentCategories?.[department.value ?? departmentLabel] ?? [];
  expect(categoryValues.length, "the selected department must have at least one RFQ category").toBeGreaterThan(0);
  const categoryLabel = typeof categoryValues[0] === "string" ? categoryValues[0] : categoryValues[0].label;
  const category = page.getByLabel("Category");
  await category.click();
  const categoryOption = page.locator(".ant-select-item-option:visible").filter({ hasText: new RegExp(`^${categoryLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) });
  await expect(categoryOption).toBeVisible();
  await categoryOption.click();
  const currency = page.getByLabel("Currency");
  await currency.click();
  await page.locator('.ant-select-item-option:visible').filter({ hasText: /^INR$/ }).click();
  await page.getByRole("spinbutton", { name: /RFQ Budget/ }).fill("10000");
  const deadline = page.getByRole("textbox", { name: /Submission Deadline/ });
  await deadline.click();
  const deadlinePicker = page.locator(".ant-picker-dropdown:visible");
  await expect(deadlinePicker).toBeVisible();
  const targetDate = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() + 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  });
  const targetDay = deadlinePicker.locator(`td[title="${targetDate}"]`);
  await expect(targetDay).toBeVisible();
  await expect(targetDay).not.toHaveClass(/ant-picker-cell-disabled/);
  await targetDay.click();
  const confirmDate = page.getByRole("button", { name: "OK", exact: true });
  if (await confirmDate.isVisible().catch(() => false)) await confirmDate.click();
  await expect(deadline).toHaveValue(/\S/);

  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("Vendor Selection", { exact: true })).toBeVisible();
  const invitedVendorCode = page.getByText(procurement.vendor.code);
  await expect(invitedVendorCode).toBeVisible();
  await invitedVendorCode.click();
  await expect(page.getByText("1 selected", { exact: true })).toBeVisible();
  const vendorSelectionCheckboxes = page.getByRole("checkbox");
  await expect(vendorSelectionCheckboxes).toHaveCount(2);
  await expect(vendorSelectionCheckboxes.nth(0)).toBeChecked();
  await expect(vendorSelectionCheckboxes.nth(1)).not.toBeChecked();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  const lineName = page.getByPlaceholder("Item name");
  await expect(lineName).toBeVisible();
  await lineName.fill("Synthetic RFQ item");
  await page.getByRole("spinbutton", { name: "Quantity" }).fill("2");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Next", exact: true }).click();

  // Required buyer documents are attached through the wizard's real upload control.
  const buyerDocuments = page.locator(".ant-card").filter({ has: page.getByText("Buyer package documents", { exact: true }) });
  await expect(buyerDocuments).toHaveCount(1);
  const documentAdder = buyerDocuments.getByRole("combobox");
  await documentAdder.click();
  await documentAdder.fill("Technical Specifications");
  await documentAdder.press("ArrowDown");
  await documentAdder.press("Enter");
  const addBuyerDocument = buyerDocuments.getByRole("button", { name: /Add/ });
  await expect(addBuyerDocument).toBeEnabled();
  await addBuyerDocument.click();
  const upload = page.locator('input[type="file"]').first();
  await upload.setInputFiles({ name: "synthetic-spec.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% synthetic UI test\n%%EOF\n") });
  await page.getByRole("button", { name: "Review", exact: true }).click();
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  // A quick duplicate submit must create one draft only. This covers the
  // production race where two POSTs created separate RFQs and the UI published
  // one while the test followed the other.
  await page.getByRole("button", { name: "Create RFQ" }).dblclick();
  await expect(page).toHaveURL(/\/buyer\/bids\/[0-9a-f-]+\?publish=1/i, { timeout: 30_000 });

  const detailUrl = new URL(page.url());
  const rfqId = detailUrl.pathname.split("/").at(-1);
  expect(rfqId).toBeTruthy();
  await expect(page.getByText(/DRAFT/i).first()).toBeVisible();
  const verify = async () => {
    const response = await page.request.get(`${backendBase}/api/v1/bid/rfqs/${rfqId}`, { headers: { Authorization: `Bearer ${auth}` } });
    expect(response.status()).toBe(200);
    const body = await response.json();
    return body.data?.rfq ?? body.data;
  };
  const draft = await verify();
  expect(draft.status).toBe("DRAFT");
  expect(draft.title).toBe(title);
  const matchingRfqsResponse = await page.request.get(
    `${backendBase}/api/v1/bid/rfqs?search=${encodeURIComponent(title)}&limit=100`,
    { headers: { Authorization: `Bearer ${auth}` } },
  );
  expect(matchingRfqsResponse.status()).toBe(200);
  const matchingRfqsBody = await matchingRfqsResponse.json();
  const matchingRfqs = matchingRfqsBody.data?.data ?? matchingRfqsBody.data;
  expect(matchingRfqs.filter((rfq) => rfq.title === title)).toHaveLength(1);

  const publishButton = page.getByRole("button", { name: /Publish (and|&) open bidding|Publish now/i }).first();
  await expect(publishButton).toBeVisible();
  await publishButton.click();
  const confirm = page.getByRole("dialog");
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Publish" }).click();
  await expect(page.getByText(/published|bidding is open/i).first()).toBeVisible({ timeout: 30_000 });
  // The publish mutation and the UI's cache refresh can complete while a
  // separate direct API read is still observing the pre-publish state. Keep
  // checking the authoritative endpoint, and require it to persist as OPEN.
  await expect.poll(async () => (await verify()).status, { timeout: 15_000 }).toBe("OPEN");
  await page.screenshot({ path: testInfo.outputPath("buyer-rfq-published.png"), fullPage: true });
  await page.reload();
  await expect(page.getByRole("button", { name: /Publish (and|&) open bidding|Publish now/i })).toHaveCount(0);
  await expect.poll(async () => (await verify()).status, { timeout: 15_000 }).toBe("OPEN");

  const readOnly = async (targetPage, token, route) => {
    const response = await targetPage.request.get(`${backendBase}/api/v1${route}`, { headers: { Authorization: `Bearer ${token}` } });
    expect(response.status(), `GET ${route}`).toBe(200);
    const body = await response.json();
    return body.data ?? body;
  };
  const accessToken = async (targetPage) => targetPage.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
  const loginAs = async (targetPage, account, portal = "buyer") => {
    await targetPage.goto(`/auth/${portal}-login/${procurement.organization.slug}`);
    const form = targetPage.locator("form").first();
    await form.getByPlaceholder(portal === "vendor" ? "Vendor Email Address" : "Email Address").fill(account.email);
    await form.getByPlaceholder("Password").fill(account.password);
    await form.locator('button[type="submit"]').click();
    await expect(targetPage).toHaveURL(portal === "vendor" ? /\/vendor\// : /\/buyer\/home/);
    return accessToken(targetPage);
  };

  // Vendor quotation is submitted from the invitation detail page, including
  // required files and commercial terms through the rendered form.
  const vendorToken = await loginAs(vendorPage, procurement.vendor, "vendor");
  await vendorPage.goto(`/vendor/bids/${rfqId}`);
  await vendorPage.getByRole("tab", { name: "Quotation" }).click();
  const rfqWithRequirements = await readOnly(page, auth, `/bid/rfqs/${rfqId}`);
  const rfqRecord = rfqWithRequirements.rfq ?? rfqWithRequirements;
  const requirements = (rfqRecord.documentRequirements ?? [])
    .filter((item) => item.audience === "VENDOR_SUBMISSION")
    .slice().sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const technical = requirements.filter((item) => item.isTechnical);
  const requiredTechnical = technical.filter((item) => item.isRequired);
  const uploadRequirements = technical.length && requiredTechnical.length
    ? [...technical, ...requirements.filter((item) => !item.isTechnical)]
    : requirements;
  const quoteInputs = vendorPage.locator('input[type="file"]');
  await expect(quoteInputs).toHaveCount(uploadRequirements.length);
  for (let index = 0; index < uploadRequirements.length; index += 1) {
    const name = `synthetic-vendor-doc-${index + 1}.pdf`;
    await quoteInputs.nth(index).setInputFiles({ name, mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n% synthetic PO lifecycle evidence\n%%EOF\n") });
    await expect(vendorPage.getByText(name, { exact: true })).toBeVisible();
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
  await vendorPage.screenshot({ path: testInfo.outputPath("vendor-quotation-submitted.png"), fullPage: true });
  const quotations = await readOnly(page, auth, `/bid/rfqs/${rfqId}/quotations`);
  const quoteRows = Array.isArray(quotations) ? quotations : quotations.data;
  const submittedQuote = quoteRows?.find((quote) => quote.status === "SUBMITTED");
  expect(submittedQuote?.quotationCode).toBeTruthy();

  // Close and evaluate are real billing/procurement transitions with backend
  // operations but had no Buyer controls; the Bid Detail controls use those
  // existing mutations and preserve their server-side authorization.
  await page.goto(`/buyer/bids/${rfqId}`);
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.locator(".ant-tabs-tab").filter({ hasText: /^Quotations$/ }).click();
  const comparisonTable = page.locator(".ant-table-wrapper").filter({ hasText: submittedQuote.quotationCode });
  await expect(comparisonTable).toHaveCount(1);
  await expect(comparisonTable).toContainText(submittedQuote.quotationCode);
  await page.getByRole("button", { name: "Close bidding" }).click();
  const closeDialog = page.getByRole("dialog");
  await expect(closeDialog).toBeVisible();
  await closeDialog.getByRole("button", { name: "Close bidding" }).click();
  await expect(page.getByText("Close bidding successful")).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await verify()).status, { timeout: 15_000 }).toBe("CLOSED");
  await page.getByRole("button", { name: "Evaluate quotations" }).click();
  await expect(page.getByText("Evaluate quotations successful")).toBeVisible({ timeout: 20_000 });
  const evaluated = await verify();
  expect(["EVALUATION", "AWARD_RECOMMENDATION", "FINAL_EVALUATION"]).toContain(evaluated.status);
  await expect(page.getByRole("button", { name: "Award L1" })).toBeVisible();
  await page.getByRole("button", { name: "Award L1" }).click();
  const awardDialog = page.getByRole("dialog");
  await expect(awardDialog).toContainText(/ranked winner/i);
  await awardDialog.getByRole("button", { name: "Award L1" }).click();
  await expect(page.getByText(/Award successful/i)).toBeVisible({ timeout: 20_000 });
  const awarded = await verify();
  expect(["AWARDED", "CONTRACTING"]).toContain(awarded.status);
  expect(awarded.awardedVendorId).toBeTruthy();

  // Create the PO from the awarded quotation and submit it using the PO page.
  const createPoResponsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith(`/bid/rfqs/${rfqId}/purchase-orders`) && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Create PO" }).click();
  const createPoResponse = await createPoResponsePromise;
  expect(createPoResponse.status(), await createPoResponse.text()).toBe(201);
  await expect(page).toHaveURL(/\/buyer\/purchase-orders\/[0-9a-f-]+/i, { timeout: 30_000 });
  const poId = new URL(page.url()).pathname.split("/").at(-1);
  const quickFillAddress = page.getByRole("button", { name: "Use bid delivery location as ship-to address" });
  await expect(quickFillAddress).toBeVisible();
  await quickFillAddress.click();
  await expect(page.getByLabel("Street address").nth(1)).toHaveValue("Synthetic ship-to address for PO rendering verification");
  const poRecord = async (targetPage, token) => {
    const result = await readOnly(targetPage, token, `/bid/purchase-orders/${poId}`);
    return result.purchaseOrder ?? result;
  };
  expect((await poRecord(page, auth)).status).toBe("DRAFT");
  const billToStreet = page.getByLabel("Street address").first();
  await expect(billToStreet).toBeEnabled();
  await billToStreet.fill("100 Synthetic Procurement Road, Test Area");
  const expectedDeliveryDate = page.getByRole("textbox", { name: "Expected delivery date" });
  await expectedDeliveryDate.click();
  const deliveryPicker = page.locator(".ant-picker-dropdown:visible");
  await expect(deliveryPicker).toBeVisible();
  const deliveryDate = await page.evaluate(() => {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  });
  const targetMonthLabel = new Intl.DateTimeFormat("en", { month: "short", year: "numeric" }).format(new Date(`${deliveryDate}T12:00:00`));
  const pickerMonth = deliveryPicker.locator(".ant-picker-header-view");
  if (!(await pickerMonth.innerText()).replace(/\s+/g, "").includes(targetMonthLabel.replace(/\s+/g, ""))) {
    await deliveryPicker.locator(".ant-picker-header-next-btn").click();
    await expect.poll(async () => (await pickerMonth.innerText()).replace(/\s+/g, "")).toContain(targetMonthLabel.replace(/\s+/g, ""));
  }
  const deliveryDay = deliveryPicker.locator(`td[title="${deliveryDate}"]`);
  await expect(deliveryDay).toBeVisible();
  await expect(deliveryDay).not.toHaveClass(/ant-picker-cell-disabled/);
  await deliveryDay.click();
  await expect(expectedDeliveryDate).toHaveValue(/^\d{4}-\d{2}-\d{2}$/);
  const submitApprovalButtons = page.getByRole("button", { name: "Submit for approval" });
  await expect(submitApprovalButtons).toHaveCount(2);
  await expect(submitApprovalButtons.first()).toBeVisible();
  await page.mouse.move(8, 8);
  await expect(page.locator(".ant-notification-notice")).toHaveCount(0, { timeout: 15_000 });
  await submitApprovalButtons.first().click();
  await expect(page.getByText(/Submitted for approval/i)).toBeVisible({ timeout: 20_000 });
  expect((await poRecord(page, auth)).status).toBe("PENDING_APPROVAL");
  const submitterAdminApproveButtons = page.getByRole("button", { name: "Approve", exact: true });
  await expect(submitterAdminApproveButtons).toHaveCount(0);
  const rejectedSelfApproval = await page.request.post(`${backendBase}/api/v1/bid/purchase-orders/${poId}/approve`, {
    headers: { Authorization: `Bearer ${auth}` },
  });
  expect(rejectedSelfApproval.status()).toBe(403);
  expect((await poRecord(page, auth)).status).toBe("PENDING_APPROVAL");

  const staffToken = await loginAs(staffPage, procurement.buyerStaff);
  await staffPage.goto(`/buyer/purchase-orders/${poId}`);
  expect((await poRecord(staffPage, staffToken)).status).toBe("PENDING_APPROVAL");
  await expect(staffPage.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);

  const approverToken = await loginAs(approverPage, procurement.buyerApprover);
  await approverPage.goto(`/buyer/purchase-orders/${poId}`);
  const approveButtons = approverPage.getByRole("button", { name: "Approve", exact: true });
  await expect(approveButtons).toHaveCount(2);
  await expect(approveButtons.first()).toBeVisible();
  await approveButtons.first().click();
  await expect(approverPage.getByText(/Purchase order approved/i)).toBeVisible({ timeout: 20_000 });
  expect((await poRecord(approverPage, approverToken)).status).toBe("APPROVED");

  await page.reload();
  const sendButtons = page.getByRole("button", { name: "Send to vendor" });
  await expect(sendButtons).toHaveCount(2);
  await expect(sendButtons.first()).toBeVisible();
  await sendButtons.first().click();
  const sendDialog = page.getByRole("dialog");
  await expect(sendDialog).toBeVisible();
  const sendConfirm = sendDialog.getByRole("button", { name: /send|confirm/i }).last();
  await expect(sendConfirm).toBeEnabled();
  await sendConfirm.click();
  await expect(page.getByText(/Purchase order sent/i)).toBeVisible({ timeout: 20_000 });
  expect((await poRecord(page, auth)).status).toBe("ISSUED");

  await vendorPage.goto(`/vendor/purchase-orders/${poId}`);
  await expect(vendorPage.getByRole("button", { name: "Acknowledge order" })).toBeVisible();
  await vendorPage.getByRole("button", { name: "Acknowledge order" }).click();
  await expect(vendorPage.getByText(/Purchase order acknowledged/i)).toBeVisible({ timeout: 20_000 });
  await vendorPage.screenshot({ path: testInfo.outputPath("vendor-po-acknowledged.png"), fullPage: true });
  const vendorOrders = await readOnly(vendorPage, vendorToken, "/bid/vendor/purchase-orders");
  const vendorOrderRows = Array.isArray(vendorOrders) ? vendorOrders : vendorOrders.data;
  expect(vendorOrderRows?.find((order) => order.id === poId)?.status).toBe("ACKNOWLEDGED");

  const unrelatedVendorToken = await loginAs(unrelatedVendorPage, procurement.otherVendor, "vendor");
  await unrelatedVendorPage.goto(`/vendor/purchase-orders/${poId}`);
  await expect(unrelatedVendorPage.getByRole("button", { name: "Acknowledge order" })).toHaveCount(0);
  const unrelatedRead = await unrelatedVendorPage.request.get(`${backendBase}/api/v1/bid/purchase-orders/${poId}`, { headers: { Authorization: `Bearer ${unrelatedVendorToken}` } });
  expect([403, 404]).toContain(unrelatedRead.status());
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
