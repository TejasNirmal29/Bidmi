import { copyFile, mkdir, readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";
import path from "node:path";
import { chromium, expect } from "@playwright/test";

const baseUrl = process.env.PLAYWRIGHT_BASE_URL;
const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const stateDirectory = path.resolve(process.env.PHASE21_BILLING_STATE_DIRECTORY ?? "../.phase14-local/playwright-billing");
if (!baseUrl || !/^http:\/\/127\.0\.0\.1:\d+$/.test(baseUrl)) throw new Error("A loopback Playwright base URL is required");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));
const platformAdmin = fixtures.platformAdminPhase15 ?? fixtures.platformAdmin;
for (const [label, account] of [["Buyer Admin", fixtures.buyer], ["Buyer Staff", fixtures.buyerStaff], ["Platform Admin", platformAdmin]]) {
  if (!account?.email || !account?.password) throw new Error(`Synthetic ${label} account is missing from the guarded fixture`);
}
await mkdir(stateDirectory, { recursive: true, mode: 0o700 });

function totp(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bytes = [];
  let buffer = 0;
  let bitCount = 0;
  for (const char of secret.toUpperCase().replace(/=+$/, "")) {
    const value = alphabet.indexOf(char);
    if (value < 0) throw new Error("Synthetic MFA secret is malformed");
    buffer = (buffer << 5) | value;
    bitCount += 5;
    if (bitCount >= 8) {
      bitCount -= 8;
      bytes.push((buffer >> bitCount) & 0xff);
    }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const browser = await chromium.launch({ channel: "chrome" });
async function saveBuyerState(account, fileName, organizationSlug = fixtures.organization.slug, landingPath = /\/buyer\/home/) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const authNetwork = [];
    page.on("response", (response) => {
      if (new URL(response.url()).pathname === "/api/v1/auth/buyer/login") authNetwork.push({ status: response.status() });
    });
    page.on("requestfailed", (request) => {
      if (new URL(request.url()).pathname === "/api/v1/auth/buyer/login") authNetwork.push({ failure: request.failure()?.errorText ?? "request failed" });
    });
    const loginUrl = `${baseUrl}/auth/buyer-login/${encodeURIComponent(organizationSlug)}`;
    await page.goto(loginUrl, { waitUntil: "domcontentloaded" });
    const email = page.locator('input[placeholder="Email Address"]');
    const password = page.locator('input[placeholder="Password"]');
    try {
      await expect(page).toHaveURL(loginUrl, { timeout: 20_000 });
      await expect(email).toBeVisible({ timeout: 20_000 });
      await expect(password).toBeVisible({ timeout: 20_000 });
    } catch (error) {
      const context = {
        requestedUrl: loginUrl,
        actualUrl: page.url(),
        title: await page.title().catch(() => "<unavailable>"),
        inputs: await page.locator("input").evaluateAll((nodes) => nodes.map((node) => ({ type: node.type, placeholder: node.getAttribute("placeholder"), ariaLabel: node.getAttribute("aria-label"), visible: Boolean(node.getClientRects().length) }))).catch(() => []),
        forms: await page.locator("form").evaluateAll((nodes) => nodes.map((node) => ({ visible: Boolean(node.getClientRects().length), text: node.innerText.slice(0, 240) }))).catch(() => []),
        bodyText: (await page.locator("body").innerText().catch(() => "<unavailable>")).slice(0, 1200),
        authNetwork,
      };
      await page.screenshot({ path: path.join(stateDirectory, `${fileName}.setup-failure.png`), fullPage: true }).catch(() => {});
      throw new Error(`Buyer login form did not become ready for ${fileName}: ${JSON.stringify(context)}; ${error.message}`);
    }
    await email.fill(account.email);
    await password.fill(account.password);
    const loginResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/auth/buyer/login");
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    const loginResponse = await loginResponsePromise;
    if (!loginResponse.ok()) throw new Error(`Synthetic Buyer login failed with HTTP ${loginResponse.status()}`);
    await expect(page).toHaveURL(landingPath);
    await context.storageState({ path: path.join(stateDirectory, fileName) });
  } finally { await context.close(); }
}

async function savePlatformState(account = platformAdmin, fileName = "platform-admin.json", allowSyntheticMfaEnrollment = false) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${baseUrl}/auth/platform`, { waitUntil: "domcontentloaded" });
    await page.locator('input[placeholder="Email Address"]').fill(account.email);
    await page.locator('input[placeholder="Password"]').fill(account.password);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await expect(page).toHaveURL(/\/auth\/platform-mfa$/);
    if (!account.mfaSecret && !allowSyntheticMfaEnrollment) throw new Error("Platform Admin MFA must first be enrolled by the guarded authenticated-local E2E");
    if (!account.mfaSecret) {
      if (!account.email.endsWith("@example.invalid")) throw new Error("Only a synthetic Platform Admin may enroll MFA from this fixture helper");
      const setupResponsePromise = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/auth/mfa/setup/init") && response.request().method() === "POST");
      await page.getByRole("button", { name: "Set up authenticator app" }).click();
      const setupResponse = await setupResponsePromise;
      if (!setupResponse.ok()) throw new Error(`Synthetic Platform Admin MFA setup failed with HTTP ${setupResponse.status()}`);
      account.mfaSecret = (await setupResponse.json()).data.manualSecret;
      if (!account.mfaSecret) throw new Error("Synthetic Platform Admin MFA setup returned no secret");
      const temporaryFixture = `${fixturePath}.${process.pid}.pending`;
      const { rename, writeFile } = await import("node:fs/promises");
      await writeFile(temporaryFixture, JSON.stringify(fixtures, null, 2), { flag: "wx", mode: 0o600 });
      await rename(temporaryFixture, fixturePath);
      const remaining = 30_000 - (Date.now() % 30_000);
      if (remaining < 8_000) await new Promise((resolve) => setTimeout(resolve, remaining + 250));
      await page.getByPlaceholder("000000").fill(totp(account.mfaSecret));
      await page.getByRole("button", { name: "Verify and enable MFA" }).click();
      await page.getByRole("button", { name: "I saved these codes" }).click();
      await expect(page).toHaveURL(/\/platform\/home/);
      await context.storageState({ path: path.join(stateDirectory, fileName) });
      return;
    }
    let verified = false;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const remaining = 30_000 - (Date.now() % 30_000);
      if (remaining < 8_000) await new Promise((resolve) => setTimeout(resolve, remaining + 250));
      const responsePromise = page.waitForResponse((response) => new URL(response.url()).pathname.endsWith("/auth/mfa/verify") && response.request().method() === "POST");
      await page.getByPlaceholder("000000").fill(totp(account.mfaSecret));
      await page.getByRole("button", { name: "Verify and continue" }).click();
      const response = await responsePromise;
      if (response.ok()) {
        verified = true;
        break;
      }
      const payload = await response.json().catch(() => ({}));
      if (attempt === 0 && response.status() === 401 && /invalid verification code/i.test(payload.message ?? "")) continue;
      throw new Error(`Synthetic Platform Admin MFA failed with HTTP ${response.status()}: ${payload.message ?? "verification rejected"}`);
    }
    if (!verified) throw new Error("Synthetic Platform Admin MFA verification did not complete");
    await expect(page).toHaveURL(/\/platform\/home/);
    await context.storageState({ path: path.join(stateDirectory, fileName) });
  } finally { await context.close(); }
}

async function saveVendorState() {
  if (!fixtures.vendor?.email || !fixtures.vendor?.password || !fixtures.organization?.slug) return;
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(`${baseUrl}/auth/vendor-login/${encodeURIComponent(fixtures.organization.slug)}`, { waitUntil: "domcontentloaded" });
    const email = page.locator('input[placeholder="Vendor Email Address"]');
    const password = page.locator('input[placeholder="Password"]');
    await expect(email).toBeVisible({ timeout: 20_000 });
    await expect(password).toBeVisible({ timeout: 20_000 });
    await email.fill(fixtures.vendor.email);
    await password.fill(fixtures.vendor.password);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await expect(page).toHaveURL(/\/vendor\//, { timeout: 20_000 });
    await context.storageState({ path: path.join(stateDirectory, "vendor.json") });
  } finally { await context.close(); }
}

try {
  const platformApprovalStates = process.env.PHASE5_PLATFORM_APPROVAL_STATES === "1";
  const adminOnly = process.env.BIDMI_LOCAL_ADMIN_STATES_ONLY === "1";
  const buyerOnly = process.env.BIDMI_LOCAL_BUYER_STATES_ONLY === "1";
  const vendorOnly = process.env.BIDMI_LOCAL_VENDOR_STATES_ONLY === "1";
  if (platformApprovalStates) {
    const reviewer = fixtures.platformAdminPhase15;
    if (!reviewer || fixtures.platformAdmin.email === reviewer.email) throw new Error("Platform price workflow requires two distinct synthetic admin identities");
    // MFA enrollment and login share the production IP throttle in this local
    // harness. Enroll both Admin identities before the six Buyer sessions.
    await savePlatformState(fixtures.platformAdmin, "platform-submitter.json", true);
    await savePlatformState(reviewer, "platform-reviewer.json", true);
  }
  if (!adminOnly && !vendorOnly && process.env.LOCAL_BILLING_E2E_BUYERS_FILE) {
    const buyerManifest = JSON.parse(await readFile(process.env.LOCAL_BILLING_E2E_BUYERS_FILE, "utf8"));
    const billingBuyers = Array.isArray(buyerManifest) ? buyerManifest : [
      ...(buyerManifest.buyers ?? []),
      ...(buyerManifest.lifecycle ? [{ ...buyerManifest.lifecycle, planCode: "BASIC", interval: "MONTH", lifecycle: true }] : []),
    ];
    if (!Array.isArray(billingBuyers)) throw new Error("Synthetic billing Buyer manifest must contain a buyers array");
    const selectedBuyers = process.env.BIDMI_LOCAL_BILLING_ONLY_LIFECYCLE === "true"
      ? billingBuyers.filter((buyer) => buyer.lifecycle || buyer.trial || buyer.planChange || buyer.planChangeDismiss)
      : process.env.BIDMI_LOCAL_BILLING_ONLY_PLAN
        ? billingBuyers.filter((buyer) => buyer.lifecycle || buyer.trial || buyer.planChange || `${buyer.planCode} ${buyer.interval}` === process.env.BIDMI_LOCAL_BILLING_ONLY_PLAN)
      : billingBuyers;
    for (const buyer of selectedBuyers) await saveBuyerState(buyer.account,
      buyer.razorpayMockViewport ? `razorpay-mock-${buyer.razorpayMockViewport}.json` : buyer.planChange ? "buyer-plan-change.json" : buyer.planChangeDismiss ? "buyer-plan-change-dismiss.json" : buyer.lifecycle ? "buyer-lifecycle.json" : buyer.trial ? "buyer-trial.json" : `buyer-${buyer.planCode}-${buyer.interval}.json`,
      buyer.slug, /\/buyer\/(?:home|billing)/);
    if (buyerOnly && selectedBuyers[0]) {
      const sourceName = selectedBuyers[0].razorpayMockViewport ? `razorpay-mock-${selectedBuyers[0].razorpayMockViewport}.json`
        : selectedBuyers[0].lifecycle ? "buyer-lifecycle.json" : selectedBuyers[0].trial ? "buyer-trial.json" : `buyer-${selectedBuyers[0].planCode}-${selectedBuyers[0].interval}.json`;
      await copyFile(path.join(stateDirectory, sourceName), path.join(stateDirectory, "buyer-admin.json"));
    }
  } else if (!adminOnly && !vendorOnly && !buyerOnly) await saveBuyerState(fixtures.buyer, "buyer-admin.json", fixtures.organization.slug, /\/buyer\/(?:home|billing)/);
  if (!adminOnly && !vendorOnly && fixtures.phase31ReconciledBuyer?.account?.email && fixtures.phase31ReconciledBuyer?.organization?.slug) {
    await saveBuyerState(fixtures.phase31ReconciledBuyer.account, "buyer-reconciled.json", fixtures.phase31ReconciledBuyer.organization.slug, /\/buyer\/(?:home|billing)/);
  }
  if (vendorOnly) {
    await saveVendorState();
  } else if (!buyerOnly && !adminOnly) {
    if (process.env.PHASE31_BUYER_ADMIN_ONLY !== "1") await saveBuyerState(fixtures.buyerStaff, "buyer-staff.json", fixtures.organization.slug, /\/buyer\/(?:home|billing)/);
    if (process.env.PHASE31_BUYER_STATES_ONLY !== "1") {
      if (fixtures.phase31Legacy?.account?.email && fixtures.phase31Legacy?.organization?.slug) {
        await saveBuyerState(fixtures.phase31Legacy.account, "legacy-buyer.json", fixtures.phase31Legacy.organization.slug);
      }
      if (fixtures.phase31TrialBilling?.account?.email && fixtures.phase31TrialBilling?.organization?.slug) {
        await saveBuyerState(fixtures.phase31TrialBilling.account, "trial-buyer.json", fixtures.phase31TrialBilling.organization.slug, /\/buyer\/(?:home|billing)/);
      }
      await saveVendorState();
      if (!platformApprovalStates && process.env.PHASE31_SKIP_PLATFORM_STATE !== "1") await savePlatformState();
    }
  }
  process.stdout.write(adminOnly ? "Created guarded synthetic Platform Admin MFA states.\n" : buyerOnly ? "Created guarded synthetic billing Buyer browser states.\n" : vendorOnly ? "Created guarded synthetic Vendor browser state.\n" : "Created guarded synthetic Buyer Admin, Buyer Staff, and MFA Platform Admin browser states.\n");
} finally {
  await browser.close();
}
