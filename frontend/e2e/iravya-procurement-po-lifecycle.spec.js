import { expect, test } from "@playwright/test";
import { createHmac } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

const backendBase = process.env.BIDMI_E2E_BACKEND_URL?.replace(/\/$/, "");
if (!backendBase) throw new Error("BIDMI_E2E_BACKEND_URL is required for the isolated Iravya Procurement E2E");
const apiBase = `${backendBase}/api/v1`;
const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));
const demo = fixtures.phase14IravyaDemo;
const phase47AuthStates = new Map();

async function openAuthenticatedPage(browser, role) {
  let auth = phase47AuthStates.get(role);
  if (!auth) {
    const page = await browser.newPage();
    const token = role === "platform"
      ? await platformLogin(page)
      : await login(page, demo.buyer, demo.organizationSlug);
    auth = { storageState: await page.context().storageState(), token };
    phase47AuthStates.set(role, auth);
    return { context: page.context(), page, token };
  }
  const context = await browser.newContext({ storageState: auth.storageState });
  return { context, page: await context.newPage(), token: auth.token };
}

async function login(page, account, orgSlug) {
  let entryScriptFailed = false;
  const trackEntryFailure = (request) => {
    if (request.url().endsWith("/src/main.jsx")) entryScriptFailed = true;
  };
  page.on("requestfailed", trackEntryFailure);
  await page.goto(`/auth/buyer-login/${orgSlug}`);
  const form = page.locator("form").first();
  await expect(page).toHaveURL(new RegExp(`/auth/buyer-login/${orgSlug}$`));
  try {
    await expect(form.getByPlaceholder("Email Address")).toBeVisible();
  } catch (error) {
    if (!entryScriptFailed) throw error;
    entryScriptFailed = false;
    await page.reload();
    await expect(form.getByPlaceholder("Email Address")).toBeVisible();
  } finally {
    page.off("requestfailed", trackEntryFailure);
  }
  await form.getByPlaceholder("Email Address").fill(account.email);
  await form.getByPlaceholder("Password").fill(account.password);
  const responsePromise = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/api/v1/auth/buyer/login"));
  await form.locator('button[type="submit"]').click();
  const response = await responsePromise;
  expect(response.status(), `Synthetic Buyer login for ${account.email}: ${await response.text()}`).toBe(200);
  await expect(page).toHaveURL(/\/buyer\/home/);
  return page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
}

function totp(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bytes = [];
  let buffer = 0;
  let bitCount = 0;
  for (const char of secret.toUpperCase().replace(/=+$/, "")) {
    const value = alphabet.indexOf(char);
    if (value < 0) throw new Error("Synthetic MFA secret is not valid base32");
    buffer = (buffer << 5) | value;
    bitCount += 5;
    if (bitCount >= 8) { bitCount -= 8; bytes.push((buffer >> bitCount) & 0xff); }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

async function platformLogin(page) {
  const platformAdmin = fixtures.platformAdminPhase15 ?? fixtures.platformAdmin;
  await page.goto("/auth/platform");
  const form = page.locator("form").first();
  await form.getByPlaceholder("Email Address").fill(platformAdmin.email);
  await form.getByPlaceholder("Password").fill(platformAdmin.password);
  const loginResponsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith("/api/v1/auth/platform/login")
      && response.request().method() === "POST",
    { timeout: 30_000 },
  );
  await form.locator('button[type="submit"]').click();
  const loginResponse = await loginResponsePromise;
  expect(loginResponse.status(), "Synthetic Platform Admin login must complete").toBe(200);
  await expect(page).toHaveURL(/\/(auth\/platform-mfa|platform\/home)$/, { timeout: 30_000 });
  if (/\/platform\/home$/.test(page.url())) {
    return page.evaluate(() => {
      const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
      return JSON.parse(root.auth || "{}").accessToken;
    });
  }
  if (!platformAdmin.mfaSecret) {
    const setupPromise = page.waitForResponse((response) => response.url().endsWith("/auth/mfa/setup/init") && response.request().method() === "POST");
    await page.getByRole("button", { name: "Set up authenticator app" }).click();
    const setup = await setupPromise;
    expect(setup.ok()).toBeTruthy();
    platformAdmin.mfaSecret = (await setup.json()).data.manualSecret;
    await writeFile(fixturePath, JSON.stringify(fixtures, null, 2), { mode: 0o600 });
    let setupVerified = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const remaining = 30_000 - (Date.now() % 30_000);
      if (remaining < 8_000) await new Promise((resolve) => setTimeout(resolve, remaining + 250));
      const confirmPromise = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/auth/mfa/setup/confirm") && response.request().method() === "POST");
      await page.getByPlaceholder("000000").fill(totp(platformAdmin.mfaSecret));
      await page.getByRole("button", { name: "Verify and enable MFA" }).click();
      const confirm = await confirmPromise;
      if (confirm.ok()) { setupVerified = true; break; }
      const payload = await confirm.json().catch(() => ({}));
      if (attempt === 0 && confirm.status() === 400 && /invalid verification code/i.test(payload.message ?? "")) continue;
      throw new Error(`Synthetic Platform Admin MFA setup failed with HTTP ${confirm.status()}: ${payload.message ?? "verification rejected"}`);
    }
    expect(setupVerified, "Synthetic Platform Admin MFA setup must verify before continuing").toBe(true);
    await page.getByRole("button", { name: "I saved these codes" }).click();
  } else {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const remaining = 30_000 - (Date.now() % 30_000);
      if (remaining < 8_000) await new Promise((resolve) => setTimeout(resolve, remaining + 250));
      const responsePromise = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/auth/mfa/verify") && response.request().method() === "POST");
      await page.getByPlaceholder("000000").fill(totp(platformAdmin.mfaSecret));
      await page.getByRole("button", { name: "Verify and continue" }).click();
      const response = await responsePromise;
      if (response.ok()) break;
      const payload = await response.json().catch(() => ({}));
      if (attempt === 0 && response.status() === 401 && /invalid verification code/i.test(payload.message ?? "")) continue;
      throw new Error(`Synthetic Platform Admin MFA failed with HTTP ${response.status()}: ${payload.message ?? "verification rejected"}`);
    }
  }
  await expect(page).toHaveURL(/\/platform\/home/);
  return page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
}

async function request(page, token, method, route, body) {
  const response = await page.request.fetch(`${apiBase}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { data: body } : {}),
  });
  let payload = {};
  try { payload = await response.json(); } catch {}
  return { response, payload, data: payload?.data ?? payload };
}

function rows(data) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.purchaseOrders)) return data.purchaseOrders;
  return [];
}

test("Platform Admin manages Iravya Vendors and Buyers only see assigned Vendor names", async ({ browser }) => {
  // Platform MFA enrollment plus isolated UI CRUD includes several full page
  // loads; keep enough budget for the measured local-browser path.
  test.setTimeout(180_000);
  expect(demo?.pricingRequestId).toBeTruthy();
  const platformPage = await browser.newPage();
  const buyerPage = await browser.newPage();
  const vendorSuffix = Date.now().toString().slice(-7);
  const initialName = `E2E Iravya Vendor ${vendorSuffix}`;
  const updatedName = `${initialName} Updated`;
  const pan = `ABCTE${vendorSuffix.slice(-4)}F`;
  const gst = `29${pan}1Z5`;
  const email = `iravya-e2e-${vendorSuffix}@example.invalid`;
  try {
    const platformToken = await platformLogin(platformPage);
    phase47AuthStates.set("platform", { storageState: await platformPage.context().storageState(), token: platformToken });
    await platformPage.goto("/platform/iravya-procurement/vendors");
    await expect(platformPage.getByRole("heading", { name: "Iravya Vendors" })).toBeVisible();
    await platformPage.getByRole("button", { name: "Add Vendor" }).first().click();
    const vendorDialog = platformPage.getByRole("dialog");
    await expect(vendorDialog).toBeVisible();
    await vendorDialog.getByLabel("Trading name").fill(initialName);
    await vendorDialog.getByLabel("Legal name").fill(`${initialName} Private Limited`);
    await vendorDialog.getByLabel("GSTIN").fill(gst);
    await vendorDialog.getByLabel("PAN").fill(pan);
    await vendorDialog.getByLabel("Primary contact name").fill("Synthetic Contact");
    await vendorDialog.getByLabel("Primary contact email").fill(email);
    await vendorDialog.getByLabel("Primary contact phone").fill("9876543210");
    await vendorDialog.getByLabel("City").fill("Pune");
    await vendorDialog.getByLabel("Address").fill("Synthetic test address");
    await selectOption(platformPage.getByRole("combobox", { name: "Supply categories" }), "Real Estate · Furniture");
    const createdResponsePromise = platformPage.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/platform/iravya-procurement/vendors"));
    await platformPage.getByRole("dialog").getByRole("button", { name: "Add Vendor" }).click();
    const createdResponse = await createdResponsePromise;
    expect(createdResponse.status(), await createdResponse.text()).toBe(201);
    const createdRow = platformPage.getByRole("row").filter({ hasText: initialName });
    await expect(createdRow).toBeVisible();
    await createdRow.getByRole("button", { name: "Activate" }).click();
    await expect(createdRow.getByText("ACTIVE")).toBeVisible();

    const managedList = await request(platformPage, platformToken, "GET", "/platform/iravya-procurement/vendors?status=ACTIVE&search=" + encodeURIComponent(initialName));
    expect(managedList.response.status()).toBe(200);
    const managedVendor = managedList.data.data.find((vendor) => vendor.tradingName === initialName);
    expect(managedVendor).toBeTruthy();

    const requestPath = `/platform/iravya-procurement/requests/${demo.pricingRequestId}`;
    const initial = await request(platformPage, platformToken, "GET", requestPath);
    expect(initial.response.status()).toBe(200);
    await platformPage.goto(`/platform/iravya-procurement/${demo.pricingRequestId}/pricing`);
    for (let itemIndex = 0; itemIndex < initial.data.items.length; itemIndex += 1) {
      await selectOption(platformPage.getByRole("combobox", { name: "Vendor" }).nth(itemIndex * 3), initialName);
      await platformPage.getByLabel("L1 Unit Price (INR)").nth(itemIndex).fill("1234.00");
      const saved = platformPage.waitForResponse((response) => response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith("/offers"));
      await platformPage.getByRole("button", { name: "Save Item Offer" }).nth(itemIndex).click();
      expect((await saved).status()).toBe(200);
    }
    await platformPage.reload();
    const persisted = await request(platformPage, platformToken, "GET", requestPath);
    expect(persisted.data.items[0].tierOffers.find((offer) => offer.tier === "L1").vendorId).toBe(managedVendor.id);

    const buyerToken = await login(buyerPage, demo.buyer, demo.organizationSlug);
    phase47AuthStates.set("buyer", { storageState: await buyerPage.context().storageState(), token: buyerToken });
    await buyerPage.goto(`/buyer/iravya-procurement/requests/${demo.pricingRequestId}`);
    const buyerRequest = await request(buyerPage, buyerToken, "GET", `/bid/iravya-procurement/requests/${demo.pricingRequestId}`);
    expect(buyerRequest.response.status()).toBe(200);
    expect(buyerRequest.data.quoteTiers).toContain("L1");
    expect(buyerRequest.data.items[0].tierOffers.find((offer) => offer.tier === "L1").vendorName).toBe(initialName);
    await expect(buyerPage.getByText("Compare offers")).toBeVisible();
    const buyerVendorName = buyerPage.getByText(initialName, { exact: false }).first();
    await buyerVendorName.scrollIntoViewIfNeeded();
    await expect(buyerVendorName).toBeVisible();
    const buyerCreate = await request(buyerPage, buyerToken, "POST", "/platform/iravya-procurement/vendors", { vendor: {}, catalogCategoryIds: [] });
    expect(buyerCreate.response.status()).toBe(403);

    await platformPage.goto("/platform/iravya-procurement/vendors");
    await platformPage.getByRole("row").filter({ hasText: initialName }).getByRole("button", { name: "Edit" }).click();
    await platformPage.getByLabel("Trading name").fill(updatedName);
    const vendorUpdate = platformPage.waitForResponse((response) => response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith(`/iravya-procurement/vendors/${managedVendor.id}`));
    await platformPage.getByRole("button", { name: "Save changes" }).click();
    expect((await vendorUpdate).status()).toBe(200);
    const updatedBuyerRequest = await request(buyerPage, buyerToken, "GET", `/bid/iravya-procurement/requests/${demo.pricingRequestId}`);
    expect(updatedBuyerRequest.data.items[0].tierOffers.find((offer) => offer.tier === "L1").vendorName).toBe(updatedName);

    await platformPage.goto("/platform/iravya-procurement");
    await expect(platformPage.getByRole("heading", { name: "Iravya Procurement" })).toBeVisible();
    await expect(platformPage.getByRole("button", { name: "GST configuration" })).toHaveCount(0);
    const taxRules = await request(platformPage, platformToken, "GET", "/platform/iravya-procurement/tax-rules");
    expect(taxRules.response.status()).toBe(404);
  } finally {
    await Promise.all([platformPage.close(), buyerPage.close()]);
  }
});

test("Concurrent Platform Admin offer edits reject the stale save and preserve local edits", async ({ browser }) => {
  test.setTimeout(180_000);
  const first = await openAuthenticatedPage(browser, "platform");
  const second = await openAuthenticatedPage(browser, "platform");
  const { page: firstPage, token } = first;
  const { page: secondPage } = second;
  const requestPath = `/platform/iravya-procurement/requests/${demo.requestId}`;
  let originalItem;
  let originalOffers;
  let offersRestored = false;
  try {
    const initial = await request(firstPage, token, "GET", requestPath);
    expect(initial.response.status()).toBe(200);
    originalItem = initial.data.items[0];
    originalOffers = originalItem.tierOffers;
    expect(originalOffers.find((offer) => offer.tier === "L1")).toBeTruthy();
    await Promise.all([
      firstPage.goto(`/platform/iravya-procurement/${demo.requestId}/pricing`),
      secondPage.goto(`/platform/iravya-procurement/${demo.requestId}/pricing`),
    ]);
    const firstPrice = firstPage.getByLabel("L1 Unit Price (INR)").nth(0);
    const secondPrice = secondPage.getByLabel("L1 Unit Price (INR)").nth(0);
    await firstPrice.fill("7777.77");
    await secondPrice.fill("8888.88");

    const firstNotice = firstPage.locator("#root").getByRole("alert").filter({ hasText: "Offers changed in another Platform Admin session" }).waitFor({ state: "visible", timeout: 30_000 });
    const secondNotice = secondPage.locator("#root").getByRole("alert").filter({ hasText: "Offers changed in another Platform Admin session" }).waitFor({ state: "visible", timeout: 30_000 });
    const conflictNotice = Promise.any([firstNotice, secondNotice]);
    const firstSave = firstPage.waitForResponse((response) => response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith("/offers"));
    const secondSave = secondPage.waitForResponse((response) => response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith("/offers"));
    await Promise.all([
      firstPage.getByRole("button", { name: "Save Item Offer" }).nth(0).click(),
      secondPage.getByRole("button", { name: "Save Item Offer" }).nth(0).click(),
    ]);
    const [firstResponse, secondResponse] = await Promise.all([firstSave, secondSave]);
    expect([firstResponse.status(), secondResponse.status()].sort()).toEqual([200, 409]);
    const conflictResponse = firstResponse.status() === 409 ? firstResponse : secondResponse;
    expect((await conflictResponse.json()).message).toMatch(/Offers changed in another Platform Admin session/i);
    await conflictNotice;

    const losingPage = firstResponse.status() === 409 ? firstPage : secondPage;
    const losingPrice = firstResponse.status() === 409 ? "7777.77" : "8888.88";
    await expect(losingPage.locator("#root").getByRole("alert").filter({ hasText: "Offers changed in another Platform Admin session" })).toBeVisible();
    await expect(losingPage.getByLabel("L1 Unit Price (INR)").nth(0)).toHaveValue(losingPrice);

    const winningPage = firstResponse.status() === 200 ? firstPage : secondPage;
    const saveButton = winningPage.getByRole("button", { name: "Save Item Offer" }).nth(0);
    const repeatSaveOne = winningPage.waitForResponse((response) => response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith("/offers"));
    await saveButton.click();
    expect((await repeatSaveOne).status()).toBe(200);
    const repeatSaveTwo = winningPage.waitForResponse((response) => response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith("/offers"));
    await saveButton.click();
    expect((await repeatSaveTwo).status()).toBe(200);

    const latest = await request(firstPage, token, "GET", requestPath);
    expect(latest.response.status()).toBe(200);
    const offers = latest.data.items[0].tierOffers;
    expect(Number(offers.find((offer) => offer.tier === "L1").price)).toBe(firstResponse.status() === 200 ? 7777.77 : 8888.88);
    expect(offers.find((offer) => offer.tier === "L1").vendorId).toBe(demo.vendorId);
    expect(offers.find((offer) => offer.tier === "L1").gstInclusive).toBe(originalOffers.find((offer) => offer.tier === "L1").gstInclusive);
    for (const tier of ["L2", "L3"]) {
      const before = originalOffers.find((offer) => offer.tier === tier);
      const after = offers.find((offer) => offer.tier === tier);
      expect(after.vendorId).toBe(before.vendorId);
      expect(Number(after.price)).toBe(Number(before.price));
      expect(after.gstInclusive).toBe(before.gstInclusive);
    }
    const restore = await request(firstPage, token, "PUT", `${requestPath}/offers`, {
      expectedUpdatedAt: latest.data.updatedAt,
      currency: "INR",
      items: [{
        itemId: originalItem.id,
        productDetails: originalItem.supplierDescription ?? originalItem.specification ?? originalItem.itemName,
        offers: originalOffers.map((offer) => ({
          tier: offer.tier,
          unitPrice: Number(offer.price),
          vendorId: offer.vendorId,
          gstInclusive: offer.gstInclusive,
        })),
      }],
    });
    expect(restore.response.status(), JSON.stringify(restore.payload)).toBe(200);
    offersRestored = true;
  } finally {
    if (originalItem && originalOffers?.length && !offersRestored) {
      const latest = await request(firstPage, token, "GET", requestPath).catch(() => null);
      if (latest?.response.ok()) {
        const restore = await request(firstPage, token, "PUT", `${requestPath}/offers`, {
          expectedUpdatedAt: latest.data.updatedAt,
          currency: "INR",
          items: [{
            itemId: originalItem.id,
            productDetails: originalItem.supplierDescription ?? originalItem.specification ?? originalItem.itemName,
            offers: originalOffers.map((offer) => ({ tier: offer.tier, unitPrice: Number(offer.price), vendorId: offer.vendorId, gstInclusive: offer.gstInclusive })),
          }],
        });
        if (restore.response.status() !== 200) throw new Error(`Could not restore the disposable procurement offer fixture: ${JSON.stringify(restore.payload)}`);
      }
    }
    await Promise.all([first.context.close(), second.context.close()]);
  }
});

async function selectOption(combo, searchText) {
  await combo.click();
  const canSearch = await combo.evaluate((element) => !element.readOnly);
  if (searchText && canSearch) {
    await combo.fill(searchText);
  }
  const option = combo.page().locator(".ant-select-item-option:visible").filter({ hasText: searchText ?? "" }).first();
  await expect(option).toBeVisible();
  await combo.press("ArrowDown");
  await combo.press("Enter");
}

test("Buyer sees actual Vendor offers and selection creates a correctly priced private draft PO", async ({ browser }) => {
  expect(demo?.requestId).toBeTruthy();
  const buyerAuth = await openAuthenticatedPage(browser, "buyer");
  const { page: buyerPage, token: buyerToken } = buyerAuth;
  const approverPage = await browser.newPage();
  const foreignBuyerContext = await browser.newContext();
  const foreignBuyerPage = await foreignBuyerContext.newPage();
  const errors = [];
  for (const page of [buyerPage, approverPage, foreignBuyerPage]) page.on("pageerror", (error) => errors.push(error.message));
  try {
    const subscription = await request(buyerPage, buyerToken, "GET", "/bid/iravya-procurement/subscription/summary");
    expect(subscription.response.status(), JSON.stringify(subscription.payload)).toBe(200);
    expect(subscription.data.status, JSON.stringify(subscription.data)).toBe("ACTIVE");
    const publicRequest = await request(buyerPage, buyerToken, "GET", `/bid/iravya-procurement/requests/${demo.requestId}`);
    expect(publicRequest.response.status()).toBe(200);
    expect(publicRequest.data.quoteTiers, JSON.stringify(publicRequest.data.items?.map((item) => item.tierOffers))).toContain("L1");
    await buyerPage.goto(`/buyer/iravya-procurement/requests/${demo.requestId}`);
    await expect(buyerPage.getByRole("heading", { name: "Furniture package for the Northstar demo workspace" })).toBeVisible();
    await expect(buyerPage.getByRole("button", { name: "Accept L1 offer" })).toBeVisible();
    await expect(buyerPage.getByText("Supplied by Aster Office Systems").first()).toBeVisible();

    const firstItem = publicRequest.data.items[0];
    expect(firstItem.tierOffers.find((offer) => offer.tier === "L1").price).toBe("8500");
    expect(Number(firstItem.tierOffers.find((offer) => offer.tier === "L1").lineTotal)).toBe(102000);
    expect(firstItem.tierOffers.find((offer) => offer.tier === "L1")).not.toHaveProperty("tax");
    expect(firstItem).not.toHaveProperty("fulfillmentVendorId");
    expect(firstItem).not.toHaveProperty("vendorPurchaseUnitPrice");
    expect(firstItem).not.toHaveProperty("vendorPurchaseGstPercent");
    expect(firstItem.tierOffers.find((offer) => offer.tier === "L1").vendorName).toBe("Aster Office Systems");

    await buyerPage.getByRole("button", { name: "Accept L1 offer" }).click();
    await buyerPage.getByRole("button", { name: "Accept offer", exact: true }).click();
    await expect(buyerPage.getByText(/1 draft purchase order created/i)).toBeVisible();
    const afterSelection = await request(buyerPage, buyerToken, "GET", `/bid/iravya-procurement/requests/${demo.requestId}`);
    expect(afterSelection.response.status()).toBe(200);
    expect(afterSelection.data.status).toBe("OFFER_SELECTED");
    expect(afterSelection.data.selectedTier).toBe("L1");

    const buyerOrders = await request(buyerPage, buyerToken, "GET", "/bid/purchase-orders?origin=IRAVYA&limit=50&page=1");
    expect(buyerOrders.response.status()).toBe(200);
    const orders = rows(buyerOrders.data);
    const po = orders.find((row) => row.iravyaRequestId === demo.requestId);
    expect(po, JSON.stringify(buyerOrders.payload)).toBeTruthy();
    expect(po.origin).toBe("IRAVYA");
    expect(po.iravyaSelectedTier).toBe("L1");
    expect(po.status).toBe("DRAFT");
    expect(po.vendorId).toBe(demo.vendorId);
    expect(Number(po.subtotalAmount)).toBeCloseTo(276500, 2);
    expect(Number(po.totalGstAmount)).toBe(0);
    expect(Number(po.netPayableAmount)).toBeCloseTo(276500, 2);

    const buyerPo = await request(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${po.id}`);
    expect(buyerPo.response.status()).toBe(200);
    const poRecord = buyerPo.data.purchaseOrder ?? buyerPo.data;
    expect(poRecord.lineItems).toHaveLength(4);
    expect(poRecord.lineItems.map((line) => line.itemName)).toEqual([
      "Executive Chairs", "Conference Tables", "Ergonomic Task Chairs", "Lockable Storage Cabinets",
    ]);
    expect(Number(poRecord.lineItems[0].unitPrice)).toBe(8500);
    expect(Number(poRecord.lineItems[0].gstPercent)).toBe(0);
    expect(poRecord.lineItems[0].gstInclusive).toBe(false);
    expect(Number(poRecord.lineItems[0].lineTotal)).toBe(102000);
    const gstIncludedLine = poRecord.lineItems.find((line) => line.itemName === "Conference Tables");
    expect(Number(gstIncludedLine.unitPrice)).toBe(38500);
    expect(gstIncludedLine.gstInclusive).toBe(false);
    expect(Number(gstIncludedLine.lineTotal)).toBe(38500);

    const foreignToken = await login(foreignBuyerPage, fixtures.phase18Procurement.foreignBuyer, fixtures.phase18Procurement.foreignOrganization.slug);
    const foreignPo = await request(foreignBuyerPage, foreignToken, "GET", `/bid/purchase-orders/${po.id}`);
    expect([403, 404]).toContain(foreignPo.response.status());

    expect(errors).toEqual([]);
  } finally {
    await buyerPage.close();
    await buyerAuth.context.close();
    await approverPage.close();
    await foreignBuyerContext.close();
  }
});

test("Platform Admin saves independent tier Vendors and prices; Buyer selection creates matching Vendor POs", async ({ browser }, testInfo) => {
  // This scenario performs two full offer saves, buyer navigation, selection,
  // and PDF extraction for multiple POs on the isolated local browser stack.
  test.setTimeout(180_000);
  expect(demo?.draftRequestId).toBeTruthy();
  const platformAuth = await openAuthenticatedPage(browser, "platform");
  const buyerAuth = await openAuthenticatedPage(browser, "buyer");
  const { page: platformPage, token: platformToken } = platformAuth;
  const { page: buyerPage, token: buyerToken } = buyerAuth;
  try {
    const vendors = await request(platformPage, platformToken, "GET", "/platform/iravya-procurement/fulfillment-vendors?status=ACTIVE&industry=Real%20Estate&category=Furniture&page=1&limit=100");
    expect(vendors.response.status()).toBe(200);
    expect(vendors.data.data.some((vendor) => vendor.id === demo.vendorId)).toBe(true);
    const requestPath = `/platform/iravya-procurement/requests/${demo.draftRequestId}`;
    const initial = await request(platformPage, platformToken, "GET", requestPath);
    expect(initial.response.status()).toBe(200);
    expect(initial.data.items).toHaveLength(2);
    await platformPage.goto(`/platform/iravya-procurement/${demo.draftRequestId}/pricing`);
    const draftTierVendor = platformPage.getByRole("combobox", { name: "Vendor" }).nth(0);
    await expect(platformPage.getByText("Product price includes GST")).toHaveCount(0);
    await expect(platformPage.getByLabel(/GST %|GST rate|tax rate/i)).toHaveCount(0);
    await selectOption(draftTierVendor, "Aster Office Systems");
    await platformPage.getByLabel("L1 Unit Price (INR)").nth(0).fill("999.00");
    const draftSave = platformPage.waitForResponse((response) => response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith("/offers"));
    await platformPage.getByRole("button", { name: "Save Item Offer" }).nth(0).click();
    expect((await draftSave).status()).toBe(200);
    const savedDraft = await request(platformPage, platformToken, "GET", requestPath);
    expect(savedDraft.data.items[0].tierOffers.find((offer) => offer.tier === "L1")).toMatchObject({ vendorId: demo.vendorId, financialModel: "SHARED_UNIT_PRICE" });
    await buyerPage.goto(`/buyer/iravya-procurement/requests/${demo.draftRequestId}`);
    await expect(buyerPage.getByRole("button", { name: "Accept L1 offer" })).toHaveCount(0);
    const blockedDraftSelection = await request(buyerPage, buyerToken, "POST", `/bid/iravya-procurement/requests/${demo.draftRequestId}/select-offer`, { tier: "L1" });
    expect([404, 409]).toContain(blockedDraftSelection.response.status());

    const vendorByIndex = [
      [demo, demo, demo],
      [demo.additionalVendors[0], demo.additionalVendors[1], demo.additionalVendors[1]],
    ];
    const priceByIndex = [["1800.00", "2100.00", "2600.00"], ["3000.00", "3300.00", "3900.00"]];
    const gstIncludedByTier = [true, false, true];
    for (let index = 0; index < initial.data.items.length; index += 1) {
      for (let tierIndex = 0; tierIndex < 3; tierIndex += 1) {
        const vendor = vendorByIndex[index][tierIndex];
        const vendorName = vendor === demo ? "Aster Office Systems" : vendor.tradingName;
        const offset = index * 3 + tierIndex;
        await selectOption(platformPage.getByRole("combobox", { name: "Vendor" }).nth(offset), vendorName);
        await platformPage.getByLabel(`${["L1", "L2", "L3"][tierIndex]} Unit Price (INR)`).nth(index).fill(priceByIndex[index][tierIndex]);
        const gstTreatment = gstIncludedByTier[tierIndex] ? "GST Inclusive" : "GST Exclusive";
        const treatmentField = platformPage.locator(".ant-form-item").filter({ hasText: `${["L1", "L2", "L3"][tierIndex]} GST treatment` }).nth(index);
        await treatmentField.getByText(gstTreatment, { exact: true }).click();
        await expect(treatmentField.locator(`input[value="${gstIncludedByTier[tierIndex]}"]`)).toBeChecked();
      }
      const savedResponse = platformPage.waitForResponse((response) => response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith("/offers"));
      await platformPage.getByRole("button", { name: "Save Item Offer" }).nth(index).click();
      const response = await savedResponse;
    expect(response.status(), await response.text()).toBe(200);
    }
    await platformPage.reload();
    const savedOffers = await request(platformPage, platformToken, "GET", requestPath);
    for (const [index, item] of savedOffers.data.items.entries()) {
      expect(item.tierOffers.map((offer) => Number(offer.price))).toEqual(priceByIndex[index].map(Number));
      expect(item.tierOffers.map((offer) => offer.vendorId)).toEqual(vendorByIndex[index].map((vendor) => vendor.vendorId));
      expect(item.tierOffers.every((offer) => offer.financialModel === "SHARED_UNIT_PRICE")).toBe(true);
      expect(item.tierOffers.map((offer) => offer.gstInclusive)).toEqual(gstIncludedByTier);
    }
    await expect(platformPage.getByLabel("L2 Unit Price (INR)").nth(0)).toHaveValue("2100.00");
    await expect(platformPage.getByText(/Internal Vendor Quotations & Evaluation|Vendor prices & L1\/L2\/L3 comparison|Save internal quotation/)).toHaveCount(0);

    await buyerPage.goto(`/buyer/iravya-procurement/requests/${demo.draftRequestId}`);
    await expect(buyerPage.getByText("Supplied by Aster Office Systems").first()).toBeVisible();
    await expect(buyerPage.getByRole("button", { name: "Accept L1 offer" })).toBeVisible();
    await expect(buyerPage.getByRole("button", { name: "Accept L2 offer" })).toBeVisible();
    const buyerRequest = await request(buyerPage, buyerToken, "GET", `/bid/iravya-procurement/requests/${demo.draftRequestId}`);
    expect(buyerRequest.response.status()).toBe(200);
    expect(buyerRequest.data.items[0].tierOffers.map((offer) => offer.gstInclusive)).toEqual(gstIncludedByTier);
    await expect(buyerPage.getByText("GST Inclusive").first()).toBeVisible();
    await expect(buyerPage.getByText(/GST Exclusive · extra where applicable/).first()).toBeVisible();
    expect(Number(buyerRequest.data.items[0].tierOffers.find((offer) => offer.tier === "L2").lineTotal)).toBe(12600);
    await buyerPage.getByRole("button", { name: "Accept L2 offer" }).click();
    await buyerPage.getByRole("button", { name: "Accept offer", exact: true }).click();
    await expect(buyerPage.getByText(/2 draft purchase orders created/i)).toBeVisible();
    const duplicateSelections = await Promise.all([
      request(buyerPage, buyerToken, "POST", `/bid/iravya-procurement/requests/${demo.draftRequestId}/select-offer`, { tier: "L2" }),
      request(buyerPage, buyerToken, "POST", `/bid/iravya-procurement/requests/${demo.draftRequestId}/select-offer`, { tier: "L2" }),
    ]);
    expect(duplicateSelections.map((result) => result.response.status())).toEqual([200, 200]);
    expect(duplicateSelections.map((result) => result.data.createdPurchaseOrders)).toEqual([[], []]);
    const orders = await request(buyerPage, buyerToken, "GET", "/bid/purchase-orders?origin=IRAVYA&limit=50&page=1");
    const selectedOrders = rows(orders.data).filter((po) => po.iravyaRequestId === demo.draftRequestId);
    expect(selectedOrders).toHaveLength(2);
    expect(new Set(selectedOrders.map((po) => po.vendorId))).toEqual(new Set([demo.vendorId, demo.additionalVendors[1].vendorId]));
    for (const po of selectedOrders) {
      const detail = await request(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${po.id}`);
      const poData = detail.data.purchaseOrder ?? detail.data;
      expect(poData.iravyaSelectedTier).toBe("L2");
      const line = poData.lineItems[0];
      const pdfResponse = await buyerPage.request.get(`${apiBase}/bid/purchase-orders/${po.id}/export/pdf`, {
        headers: { Authorization: `Bearer ${buyerToken}` },
      });
      expect(pdfResponse.status()).toBe(200);
      expect(pdfResponse.headers()["content-type"]).toContain("application/pdf");
      const pdfPath = testInfo.outputPath(`${po.poCode.replace(/[^a-zA-Z0-9-]/g, "-")}.pdf`);
      await writeFile(pdfPath, await pdfResponse.body());
      // Layout mode places adjacent amount columns between words in labels,
      // making valid PDF text appear as "GST not 3,300.00 calculated".
      const pdfText = execFileSync("pdftotext", [pdfPath, "-"], { encoding: "utf8" }).replace(/\s+/g, " ");
      expect(pdfText).toContain(poData.vendor.tradingName);
      expect(pdfText).toContain(line.itemName);
      expect(pdfText).toContain(String(line.quantity));
      expect(pdfText).toContain("Exclusive");
      expect(pdfText).toContain("Exclusive: GST extra where applicable");
      expect(pdfText).toContain("Offer amount (GST not calculated)");
      expect(pdfText).toContain("GST amount not calculated");
      if (line.itemName === "Executive Chairs") {
        expect(Number(line.unitPrice)).toBe(2100);
        expect(Number(line.gstPercent)).toBe(0);
        expect(Number(line.lineTotal)).toBe(12600);
      } else {
        expect(Number(line.unitPrice)).toBe(3300);
        expect(Number(line.gstPercent)).toBe(0);
        expect(Number(line.lineTotal)).toBe(3300);
        expect(Number(poData.subtotalAmount)).toBe(3300);
        expect(Number(poData.totalGstAmount)).toBe(0);
        expect(pdfText).toContain(Number(line.unitPrice).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
        expect(pdfText).toContain(Number(line.lineTotal).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      }
    }
  } finally {
    await Promise.all([platformAuth.context.close(), buyerAuth.context.close()]);
  }
});
test("L1, L2 and L3 persist independent Vendors and prices across refresh", async ({ browser }) => {
  expect(demo?.mixedRequestId).toBeTruthy();
  expect(demo?.additionalVendors).toHaveLength(2);
  const platformAuth = await openAuthenticatedPage(browser, "platform");
  const { page: platformPage, token: platformToken } = platformAuth;
  const vendors = [demo, ...demo.additionalVendors];
  try {
    const requestPath = `/platform/iravya-procurement/requests/${demo.mixedRequestId}`;
    const initial = await request(platformPage, platformToken, "GET", requestPath);
    expect(initial.response.status()).toBe(200);
    expect(initial.data.items).toHaveLength(3);
    await platformPage.goto(`/platform/iravya-procurement/${demo.mixedRequestId}/pricing`);

    const tiers = ["L1", "L2", "L3"];
    const plan = [
      [
        { vendor: vendors[0], price: "1700.00" },
        { vendor: vendors[1], price: "1900.00" },
        { vendor: vendors[1], price: "2300.00" },
      ],
      [
        { vendor: vendors[1], price: "1900.00" },
        { vendor: vendors[2], price: "2100.00" },
        { vendor: vendors[0], price: "2500.00" },
      ],
      [
        { vendor: vendors[2], price: "2100.00" },
        { vendor: vendors[0], price: "2300.00" },
        { vendor: vendors[2], price: "2700.00" },
      ],
    ];
    for (const [itemIndex] of initial.data.items.entries()) {
      for (let tierIndex = 0; tierIndex < tiers.length; tierIndex += 1) {
        const entry = plan[itemIndex][tierIndex];
        const vendorName = entry.vendor === demo ? "Aster Office Systems" : entry.vendor.tradingName;
        const offset = itemIndex * tiers.length + tierIndex;
        await selectOption(platformPage.getByRole("combobox", { name: "Vendor" }).nth(offset), vendorName);
        await platformPage.getByLabel(`${tiers[tierIndex]} Unit Price (INR)`).nth(itemIndex).fill(entry.price);
        const gstInclusive = tierIndex !== 1;
        const treatmentField = platformPage.locator(".ant-form-item").filter({ hasText: `${tiers[tierIndex]} GST treatment` }).nth(itemIndex);
        await treatmentField.getByText(gstInclusive ? "GST Inclusive" : "GST Exclusive", { exact: true }).click();
      }
      const saveOffers = platformPage.waitForResponse((response) => response.request().method() === "PUT" && new URL(response.url()).pathname.endsWith("/offers"));
      await platformPage.getByRole("button", { name: "Save Item Offer" }).nth(itemIndex).click();
      const response = await saveOffers;
      expect(response.status(), await response.text()).toBe(200);
    }
    await platformPage.reload();
    const finalRequest = await request(platformPage, platformToken, "GET", requestPath);
    for (const [itemIndex, item] of finalRequest.data.items.entries()) {
      for (let tierIndex = 0; tierIndex < tiers.length; tierIndex += 1) {
        const offer = item.tierOffers.find((candidate) => candidate.tier === tiers[tierIndex]);
        expect(Number(offer.price)).toBe(Number(plan[itemIndex][tierIndex].price));
        expect(offer.vendorId).toBe(plan[itemIndex][tierIndex].vendor.vendorId);
        expect(offer.financialModel).toBe("SHARED_UNIT_PRICE");
        expect(offer.gstInclusive).toBe(tierIndex !== 1);
      }
    }
    expect(finalRequest.data.items[0].tierOffers[1].vendorId).toBe(finalRequest.data.items[0].tierOffers[2].vendorId);
    expect(finalRequest.data.items[0].vendorPurchaseUnitPrice).toBeNull();
    expect(finalRequest.data.items[0].fulfillmentVendorId).toBeNull();
  } finally {
    await platformAuth.context.close();
  }
});

test("L3 selection creates Vendor-specific POs with its own prices and no Procurement GST", async ({ browser }, testInfo) => {
  // Three independent submit/approve/issue sequences include full page loads and email verification.
  test.setTimeout(360_000);
  const buyerAuth = await openAuthenticatedPage(browser, "buyer");
  const { page: buyerPage, token: buyerToken } = buyerAuth;
  const approverPage = await browser.newPage();
  const platformAuth = await openAuthenticatedPage(browser, "platform");
  const { page: platformPage, token: platformToken } = platformAuth;
  const vendors = [demo, ...demo.additionalVendors];
  const vendorById = new Map(vendors.map((vendor) => [vendor.vendorId, vendor]));
  let historicalIntegrityChecked = false;
  let missingIssuanceDocumentChecked = false;
  try {
    await buyerPage.goto(`/buyer/iravya-procurement/requests/${demo.mixedRequestId}`);
    await expect(buyerPage.getByRole("button", { name: "Accept L3 offer" })).toBeVisible();
    await buyerPage.getByRole("button", { name: "Accept L3 offer" }).click();
    await buyerPage.getByRole("button", { name: "Accept offer", exact: true }).click();
    await expect(buyerPage.getByText(/3 draft purchase orders created/i)).toBeVisible();
    const orderList = await request(buyerPage, buyerToken, "GET", "/bid/purchase-orders?origin=IRAVYA&limit=100&page=1");
    const orders = rows(orderList.data).filter((row) => row.iravyaRequestId === demo.mixedRequestId);
    expect(orders).toHaveLength(3);
    expect(new Set(orders.map((order) => order.vendorId)).size).toBe(3);

    for (const po of orders) {
      const vendor = vendorById.get(po.vendorId);
      expect(vendor).toBeTruthy();
      const vendorIndex = vendors.findIndex((entry) => entry.vendorId === po.vendorId);
      const detail = await request(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${po.id}`);
      const poData = detail.data.purchaseOrder ?? detail.data;
      expect(poData.lineItems).toHaveLength(1);
      expect(poData.iravyaSelectedTier).toBe("L3");
      const line = poData.lineItems[0];
      if (line.itemName.includes("Executive Chairs")) {
        expect(vendorIndex).toBe(1);
        expect(Number(line.unitPrice)).toBe(2300);
        expect(Number(line.gstPercent)).toBe(0);
        expect(line.gstInclusive).toBe(true);
        expect(Number(line.lineTotal)).toBe(4600);
        expect(Number(poData.subtotalAmount)).toBe(4600);
        expect(Number(poData.totalGstAmount)).toBe(0);
      } else if (line.itemName.includes("Conference Tables")) {
        expect(vendorIndex).toBe(0);
        expect(Number(line.unitPrice)).toBe(2500);
        expect(Number(line.gstPercent)).toBe(0);
        expect(line.gstInclusive).toBe(true);
        expect(Number(line.lineTotal)).toBe(2500);
        expect(Number(poData.subtotalAmount)).toBe(2500);
        expect(Number(poData.totalGstAmount)).toBe(0);
      } else {
        expect(vendorIndex).toBe(2);
        expect(Number(line.unitPrice)).toBe(2700);
        expect(Number(line.gstPercent)).toBe(0);
        expect(line.gstInclusive).toBe(true);
        expect(Number(line.lineTotal)).toBe(8100);
        expect(Number(poData.subtotalAmount)).toBe(8100);
        expect(Number(poData.totalGstAmount)).toBe(0);
      }
      const vendorName = vendor === demo ? "Aster Office Systems" : vendor.tradingName;
      await buyerPage.goto("/buyer/purchase-orders");
      await buyerPage.getByRole("tab", { name: "Iravya Procurement POs" }).click();
      const row = buyerPage.getByRole("tabpanel", { name: "Iravya Procurement POs" }).getByRole("row").filter({ hasText: po.poCode });
      await expect(row).toContainText(vendorName);
      await row.getByRole("button", { name: "View" }).click();
      await expect(buyerPage.getByLabel("Item", { exact: true })).toHaveValue(poData.lineItems[0].itemName);
      await expect(buyerPage.getByLabel("Qty", { exact: true })).toHaveValue(String(poData.lineItems[0].quantity));
      await expect(buyerPage.getByText("Included in price", { exact: true })).toBeVisible();
      const terms = buyerPage.getByRole("combobox", { name: "Payment terms" });
      await terms.click();
      await terms.fill("Net 30");
      await terms.press("ArrowDown");
      await terms.press("Enter");
      const submit = buyerPage.locator("button:visible").filter({ hasText: "Submit for approval" }).first();
      await expect(submit).toBeEnabled();
      const submitResponse = buyerPage.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/purchase-orders/${po.id}/submit-approval`));
      await submit.click();
      expect((await submitResponse).status()).toBe(200);
    }

    const approverToken = await login(approverPage, demo.approver, demo.organizationSlug);
    for (const po of orders) {
      const vendor = vendorById.get(po.vendorId);
      const vendorName = vendor === demo ? "Aster Office Systems" : vendor.tradingName;
      const detail = await request(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${po.id}`);
      const poData = detail.data.purchaseOrder ?? detail.data;
      const line = poData.lineItems[0];
      await approverPage.goto(`/buyer/purchase-orders/${po.id}`);
      const approve = approverPage.locator("button:visible").filter({ hasText: /^Approve$/ }).first();
      const approveResponse = approverPage.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/purchase-orders/${po.id}/approve`));
      await approve.click();
      expect((await approveResponse).status()).toBe(200);
      const duplicateApproval = await request(approverPage, approverToken, "POST", `/bid/purchase-orders/${po.id}/approve`, {});
      expect([400, 409]).toContain(duplicateApproval.response.status());
      await buyerPage.goto(`/buyer/purchase-orders/${po.id}`);
      const issue = buyerPage.locator("button:visible").filter({ hasText: "Send to vendor" }).first();
      await issue.click();
      const confirm = buyerPage.getByRole("button", { name: "Confirm and send" });
      const issueResponse = buyerPage.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/purchase-orders/${po.id}/issue`));
      await confirm.click();
      const issuedResponse = await issueResponse;
      expect(issuedResponse.status()).toBe(200);
      const issuedData = (await issuedResponse.json()).data;
      expect(issuedData.status).toBe("ISSUED");
      expect(issuedData.lineItems[0].gstInclusive).toBe(true);
      const duplicateIssues = await Promise.all([
        request(buyerPage, buyerToken, "POST", `/bid/purchase-orders/${po.id}/issue`, { confirm: true }),
        request(buyerPage, buyerToken, "POST", `/bid/purchase-orders/${po.id}/issue`, { confirm: true }),
      ]);
      expect(duplicateIssues.map((result) => result.response.status())).toEqual([200, 200]);
      expect(duplicateIssues.map((result) => result.data.emailSent)).toEqual([false, false]);
      await buyerPage.reload();
      await expect(buyerPage.getByText("Sent", { exact: true }).first()).toBeVisible();
      await expect.poll(async () => {
        const capture = await readFile(process.env.PHASE31_FAKE_EMAIL_CAPTURE, "utf8").catch(() => "");
        return capture.split("\n").filter(Boolean).map((line) => JSON.parse(line)).find((entry) => entry.payload?.poId === po.id) ?? null;
      }, { timeout: 15_000 }).toMatchObject({
        to: vendorById.get(po.vendorId).vendorUser.email,
        template: "PURCHASE_ORDER_ISSUED",
        payload: { origin: "IRAVYA", poId: po.id, attachment: { contentType: "application/pdf", filename: expect.stringMatching(/\.pdf$/) } },
      });
      const messages = (await readFile(process.env.PHASE31_FAKE_EMAIL_CAPTURE, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((entry) => entry.payload?.poId === po.id);
      expect(messages).toHaveLength(1);
      expect(messages[0].payload.portalUrl).toBeUndefined();
      const pdfBuffer = Buffer.from(messages[0].payload.attachment.contentBase64, "base64");
      expect(pdfBuffer.subarray(0, 5).toString()).toBe("%PDF-");

      if (!historicalIntegrityChecked) {
        historicalIntegrityChecked = true;
        const sourceVendor = await request(platformPage, platformToken, "GET", `/platform/iravya-procurement/vendors/${po.vendorId}`);
        expect(sourceVendor.response.status()).toBe(200);
        const profile = sourceVendor.data;
        const renamedVendor = `${vendorName} Renamed After Issue`;
        const vendorUpdate = await request(platformPage, platformToken, "PUT", `/platform/iravya-procurement/vendors/${po.vendorId}`, {
          vendor: {
            name: renamedVendor,
            legalName: profile.legalName ?? `${renamedVendor} Legal Entity`,
            gst: "29ABCDE1234F1Z5",
            pan: "ABCDE1234F",
            categories: profile.supplyCategories?.length ? profile.supplyCategories : ["Furniture"],
            contactPerson: profile.contactPerson ?? "Synthetic Test Contact",
            email: profile.primaryEmail,
            secondaryEmail: profile.secondaryEmail ?? undefined,
            secondaryContactName: profile.contacts?.[0]?.name,
            secondaryPhone: profile.contacts?.[0]?.phone,
            phone: profile.primaryPhone ?? "9876543210",
            location: profile.city || "Pune",
            address: profile.address || "Synthetic address",
            website: profile.website ?? undefined,
          },
          catalogCategoryIds: profile.iravyaCatalogCategories.map((entry) => entry.category.id),
        });
        expect(vendorUpdate.response.status(), JSON.stringify(vendorUpdate.payload)).toBe(200);

        const sourceRequest = await request(platformPage, platformToken, "GET", `/platform/iravya-procurement/requests/${demo.mixedRequestId}`);
        const sourceItem = sourceRequest.data.items.find((entry) => entry.itemName === line.itemName);
        const sourceOffer = sourceItem.tierOffers.find((entry) => entry.tier === "L3");
        const offerEditAfterSelection = await request(platformPage, platformToken, "PUT", `/platform/iravya-procurement/requests/${demo.mixedRequestId}/offers`, {
          expectedUpdatedAt: sourceRequest.data.updatedAt,
          currency: "INR",
          items: [{
            itemId: sourceItem.id,
            productDetails: sourceItem.supplierDescription ?? sourceItem.itemName,
            offers: [{ tier: "L3", unitPrice: "9999.99", vendorId: sourceOffer.vendorId, gstInclusive: false }],
          }],
        });
        expect(offerEditAfterSelection.response.status()).toBe(409);

        const financialEditAfterIssue = await request(buyerPage, buyerToken, "PATCH", `/bid/purchase-orders/${po.id}`, {
          lineItems: [{ id: line.id, itemName: line.itemName, quantity: Number(line.quantity), uom: line.uom, unitPrice: 1, gstPercent: 18 }],
        });
        expect(financialEditAfterIssue.response.status()).toBe(400);
        expect(financialEditAfterIssue.payload.message).toMatch(/sent and cannot be edited/i);

        const historicalDetail = await request(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${po.id}`);
        const historicalPo = historicalDetail.data.purchaseOrder ?? historicalDetail.data;
        expect(historicalPo.vendorNameSnapshot).toBe(vendorName);
        expect(historicalPo.vendor.tradingName).toBe(renamedVendor);
        expect(Number(historicalPo.lineItems[0].unitPrice)).toBe(Number(line.unitPrice));
        expect(Number(historicalPo.lineItems[0].quantity)).toBe(Number(line.quantity));
        expect(historicalPo.lineItems[0].gstInclusive).toBe(line.gstInclusive);
        await buyerPage.reload();
        await expect(buyerPage.getByText(vendorName, { exact: true })).toBeVisible();
        await expect(buyerPage.getByText(renamedVendor, { exact: true })).toHaveCount(0);
      }

      const exportedPdf = await buyerPage.request.get(`${apiBase}/bid/purchase-orders/${po.id}/export/pdf`, {
        headers: { Authorization: `Bearer ${buyerToken}` },
      });
      expect(exportedPdf.status()).toBe(200);
      expect(Buffer.from(await exportedPdf.body())).toEqual(pdfBuffer);
      const pdfPath = testInfo.outputPath(`${po.poCode.replace(/[^a-zA-Z0-9-]/g, "-")}-issued.pdf`);
      await writeFile(pdfPath, pdfBuffer);
      const pdfText = execFileSync("pdftotext", [pdfPath, "-"], { encoding: "utf8" }).replace(/\s+/g, " ");
      expect(pdfText).toContain(vendorName);
      expect(pdfText).toContain(line.itemName);
      expect(pdfText).toContain(String(line.quantity));
      expect(pdfText).toContain("Inclusive");
      expect(pdfText).toContain("Inclusive: Unit Price includes applicable GST");
      expect(pdfText).toContain("Offer amount (GST not calculated)");
      expect(pdfText).toContain(Number(line.unitPrice).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      expect(pdfText).toContain(Number(line.lineTotal).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

      if (!missingIssuanceDocumentChecked) {
        missingIssuanceDocumentChecked = true;
        const issuedDetail = await request(buyerPage, buyerToken, "GET", `/bid/purchase-orders/${po.id}`);
        const issuedPo = issuedDetail.data.purchaseOrder ?? issuedDetail.data;
        const issuanceDocument = issuedPo.documents.find((document) => document.documentType === "Generated PO");
        expect(issuanceDocument?.fileUrl).toMatch(/^\/uploads\//);
        const uploadRoot = path.resolve(process.env.PHASE31_UPLOAD_BASE_DIR);
        const persistedPdf = path.resolve(uploadRoot, issuanceDocument.fileUrl.replace(/^\/uploads\//, ""));
        expect(persistedPdf.startsWith(`${uploadRoot}${path.sep}`)).toBe(true);
        await unlink(persistedPdf);
        const missingExport = await buyerPage.request.get(`${apiBase}/bid/purchase-orders/${po.id}/export/pdf`, {
          headers: { Authorization: `Bearer ${buyerToken}` },
        });
        expect(missingExport.status()).toBe(404);
        expect((await missingExport.json()).message).toMatch(/issued purchase order document is unavailable/i);
        const issueRetry = await request(buyerPage, buyerToken, "POST", `/bid/purchase-orders/${po.id}/issue`, { confirm: true });
        expect(issueRetry.response.status()).toBe(200);
        expect(issueRetry.data.emailSent).toBe(false);
        const repeatedMissingExport = await buyerPage.request.get(`${apiBase}/bid/purchase-orders/${po.id}/export/pdf`, {
          headers: { Authorization: `Bearer ${buyerToken}` },
        });
        expect(repeatedMissingExport.status()).toBe(404);
        await expect(stat(persistedPdf)).rejects.toMatchObject({ code: "ENOENT" });
      }
    }
  } finally {
    await Promise.all([buyerAuth.context.close(), approverPage.close(), platformAuth.context.close()]);
  }
});

test("three vendors quote separate items: Internal delivery tracking permits closure after all POs complete", async ({ browser }) => {
  const buyerPage = await browser.newPage();
  const platformPage = await browser.newPage();
  try {
    const buyerToken = await login(buyerPage, demo.buyer, demo.organizationSlug);
    const orderList = await request(buyerPage, buyerToken, "GET", "/bid/purchase-orders?origin=IRAVYA&limit=100&page=1");
    const orders = rows(orderList.data).filter((row) => row.iravyaRequestId === demo.mixedRequestId);
    expect(orders).toHaveLength(3);
    for (const po of orders) {
      await buyerPage.goto(`/buyer/purchase-orders/${po.id}`);
      await expect(buyerPage.getByRole("button", { name: "Mark delivered" })).toBeVisible();
      await buyerPage.getByRole("button", { name: "Mark delivered" }).click();
      const dialog = buyerPage.locator(".ant-modal-wrap:visible");
      await expect(dialog).toBeVisible();
      const confirm = dialog.getByRole("button", { name: "Confirm delivery" });
      const switches = dialog.getByRole("switch");
      if (await switches.count()) { await expect(switches.first()).toBeChecked(); await switches.first().click(); }
      const deliveredResponse = buyerPage.waitForResponse((response) => response.request().method() === "POST" && new URL(response.url()).pathname.endsWith(`/purchase-orders/${po.id}/deliver`));
      await confirm.click();
      expect((await deliveredResponse).status()).toBe(200);
      await buyerPage.reload();
      await expect(buyerPage.getByText("Delivered", { exact: true }).first()).toBeVisible();
    }

    const platformToken = await platformLogin(platformPage);
    const requestPath = `/platform/iravya-procurement/requests/${demo.mixedRequestId}`;
    const progress = platformPage.waitForResponse((response) => response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith("/status"));
    await platformPage.goto(`/platform/iravya-procurement/${demo.mixedRequestId}`);
    await platformPage.getByRole("button", { name: "Mark in progress" }).click();
    expect((await progress).status()).toBe(200);
    const completion = platformPage.waitForResponse((response) => response.request().method() === "PATCH" && new URL(response.url()).pathname.endsWith("/status"));
    await platformPage.getByRole("button", { name: "Mark complete" }).click();
    expect((await completion).status()).toBe(200);
    const finalRequest = await request(platformPage, platformToken, "GET", requestPath);
    expect(finalRequest.data.status).toBe("COMPLETED");
  } finally {
    await Promise.all([buyerPage.close(), platformPage.close()]);
  }
});
