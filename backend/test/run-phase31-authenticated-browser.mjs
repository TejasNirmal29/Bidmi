import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import net from "node:net";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { startDeterministicRazorpayFake } from "./deterministic-razorpay-fake.mjs";
import bcrypt from "bcrypt";

const backendDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = path.resolve(backendDirectory, "..");
const frontendDirectory = path.join(workspaceRoot, "frontend");
const browserArtifactRoot = path.join(frontendDirectory, "test-results", `phase44-${new Date().toISOString().replaceAll(":", "-")}`);
const environment = {};
for (const key of ["PATH", "Path", "SystemRoot", "WINDIR", "ComSpec", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "USERPROFILE", "PLAYWRIGHT_BROWSERS_PATH", "RAYON_NUM_THREADS"]) {
  if (process.env[key]) environment[key] = process.env[key];
}
// Billing period and audit columns use PostgreSQL TIMESTAMP (without zone).
// Match their established UTC semantics for node-postgres date serialization.
environment.TZ = "UTC";
const windows = process.platform === "win32";
const extension = windows ? ".exe" : "";
const pgBin = async (name) => {
  const configured = process.env.BIDMI_TEST_POSTGRES_BIN;
  if (configured) return path.join(configured, `${name}${extension}`);
  const { readdir } = await import("node:fs/promises");
  const root = "C:\\Program Files\\PostgreSQL";
  const versions = (await readdir(root, { withFileTypes: true })).filter((x) => x.isDirectory() && /^\d+$/.test(x.name)).sort((a,b) => Number(b.name)-Number(a.name));
  for (const version of versions) {
    const candidate = path.join(root, version.name, "bin", `${name}${extension}`);
    try { await stat(candidate); return candidate; } catch {}
  }
  throw new Error(`PostgreSQL binary ${name} was not found`);
};
const pgInit = await pgBin("initdb");
const pgCtl = await pgBin("pg_ctl");
const pgControl = await pgBin("pg_controldata");
const { Client } = await import("pg");

async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (port < 10_000) throw new Error("OS-selected port was outside the guarded high-port range");
  return port;
}

function launch(command, args, options = {}) {
  const { capture = false, ...spawnOptions } = options;
  return spawn(command, args, { env: environment, windowsHide: true, stdio: capture ? ["ignore", "pipe", "pipe"] : "inherit", ...spawnOptions });
}
function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = launch(command, args, options);
    let stdout = "", stderr = "";
    if (options.capture) {
      child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
      child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    }
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code: code ?? (signal ? 1 : 0), stdout, stderr }));
  });
}
function runBrowserGroup(playwright, files, name, env) {
  return run(process.execPath, [playwright, ...files, "--trace=retain-on-failure", "--reporter=list"], {
    cwd: frontendDirectory,
    env: { ...env, PLAYWRIGHT_OUTPUT_DIR: path.join(browserArtifactRoot, name) },
    capture: true,
  });
}
async function waitForHealth(apiUrl, child, getTail) {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Disposable API exited before health check: ${getTail()}`);
    try { const response = await fetch(`${apiUrl}/api/v1/health`, { signal: AbortSignal.timeout(1500) }); if (response.ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  throw new Error(`Disposable API health check timed out: ${getTail()}`);
}
async function waitForFrontend(frontendUrl, child) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error("Disposable Vite process exited before readiness");
    try { const response = await fetch(`${frontendUrl}/auth/platform`, { signal: AbortSignal.timeout(1000) }); if (response.ok) return; } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Disposable Vite process did not become ready");
}
function testOnlyPolicy(planCode, planId, autoTrialFixture) {
  return {
    checkoutEnabled: false,
    prices: [
      { planCode, interval: "YEAR", currency: "INR", amountMinor: 100, razorpayPlanId: planId, approved: true, approvalRef: "phase31-disposable-fixture-only" },
    ],
    intervals: { approved: true, decisionRef: "phase31-disposable-fixture-only" },
    subscriptionTerm: { approved: true, decisionRef: "phase31-disposable-fixture-only", cycleCounts: { MONTH: 12, YEAR: 1 } },
    trial: { approved: true, decisionRef: "phase31-disposable-fixture-only", policyVersion: "phase31-basic-30-day-v1", enabled: true, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND" },
    trialCatalog: { approved: true, decisionRef: autoTrialFixture.decisionRef, enabled: true, code: autoTrialFixture.code, version: autoTrialFixture.version, planCode: "BASIC", decoupledFromPaidPricing: true, decouplingDecisionRef: autoTrialFixture.decouplingDecisionRef },
    renewal: { approved: true, decisionRef: "phase31-disposable-fixture-only", retryAfterDays: [], gracePeriodDays: 0, restriction: "READ_ONLY" },
    cancellation: { approved: true, decisionRef: "phase31-disposable-fixture-only", effectiveTiming: "PERIOD_END", reactivationAllowed: true, retentionDays: 1 },
    tax: { approved: true, decisionRef: "phase31-disposable-fixture-only", pricingMode: "EXCLUSIVE", placeOfSupplyRule: "test only", taxRateSource: "test only", complianceReference: "test only" },
    invoice: { approved: true, decisionRef: "phase31-disposable-fixture-only", issuer: "test only", authoritativeDocument: "APPLICATION", numberingPolicy: "test only", complianceReference: "test only" },
    planChanges: { approved: true, decisionRef: "phase31-disposable-fixture-only", effectiveTiming: "PERIOD_END", prorationTreatment: "NONE", overQuotaHandling: "BLOCK" },
    enterpriseSelfService: { approved: true, decisionRef: "phase31-disposable-fixture-only", enabled: false },
    entitlementActivation: { approved: true, decisionRef: "phase31-disposable-fixture-only", enabled: true },
    legacyOrganizationMapping: { approved: false, decisionRef: null },
  };
}

const syntheticTestModeScope = "phase31-synthetic-checkout";
const syntheticExternalApprovalRef = "phase31-synthetic-provider-verification-only";
const syntheticPlanPrices = [
  { planCode: "BASIC", interval: "MONTH", amountMinor: 10_001, razorpayPlanId: "plan_phase31_basic_month" },
  { planCode: "BASIC", interval: "YEAR", amountMinor: 10_002, razorpayPlanId: "plan_phase31_basic_year" },
  { planCode: "BUSINESS", interval: "MONTH", amountMinor: 10_003, razorpayPlanId: "plan_phase31_business_month" },
  { planCode: "BUSINESS", interval: "YEAR", amountMinor: 10_004, razorpayPlanId: "plan_phase31_business_year" },
  { planCode: "ENTERPRISE", interval: "MONTH", amountMinor: 10_005, razorpayPlanId: "plan_phase31_enterprise_month" },
  { planCode: "ENTERPRISE", interval: "YEAR", amountMinor: 10_006, razorpayPlanId: "plan_phase31_enterprise_year" },
].map((price) => ({ ...price, currency: "INR", approved: true, approvalRef: "phase31-synthetic-commercial-approval-only" }));

function syntheticTestModePolicy() {
  return {
    checkoutEnabled: true,
    prices: syntheticPlanPrices,
    intervals: { approved: true, decisionRef: "phase31-synthetic-interval-approval-only" },
    subscriptionTerm: { approved: true, decisionRef: "phase31-synthetic-term-approval-only", cycleCounts: { MONTH: 12, YEAR: 1 } },
    trial: { approved: true, decisionRef: "phase31-synthetic-trial-approval-only", enabled: false, durationDays: null, perOrganizationLimit: null, paymentMethodRequired: null, postExpiryBehavior: null },
    renewal: { approved: true, decisionRef: "phase31-synthetic-renewal-approval-only", retryAfterDays: [], gracePeriodDays: 0, restriction: "READ_ONLY" },
    cancellation: { approved: true, decisionRef: "phase31-synthetic-cancel-approval-only", effectiveTiming: "PERIOD_END", reactivationAllowed: true, retentionDays: 0 },
    tax: { approved: true, decisionRef: "phase31-synthetic-tax-approval-only", pricingMode: "EXCLUSIVE", placeOfSupplyRule: "synthetic test only", taxRateSource: "synthetic test only", complianceReference: "phase31-synthetic-only" },
    invoice: { approved: true, decisionRef: "phase31-synthetic-invoice-approval-only", issuer: "synthetic test only", authoritativeDocument: "APPLICATION", numberingPolicy: "synthetic test only", complianceReference: "phase31-synthetic-only" },
    planChanges: { approved: true, decisionRef: "phase31-synthetic-plan-change-approval-only", effectiveTiming: "PERIOD_END", prorationTreatment: "NONE", overQuotaHandling: "BLOCK" },
    enterpriseSelfService: { approved: true, decisionRef: "phase31-synthetic-enterprise-approval-only", enabled: false },
    entitlementActivation: { approved: true, decisionRef: "phase31-synthetic-entitlement-approval-only", enabled: true },
    legacyOrganizationMapping: { approved: false, decisionRef: null },
  };
}

const localBillingPrices = [
  { planCode: "BASIC", interval: "MONTH", amountMinor: 1_180_000, baseMinor: 1_000_000, taxMinor: 180_000, razorpayPlanId: "plan_Tvc4oiPXLmRGAv" },
  { planCode: "BASIC", interval: "YEAR", amountMinor: 14_160_000, baseMinor: 12_000_000, taxMinor: 2_160_000, razorpayPlanId: "plan_Tvc75n4yVR7qjF" },
  { planCode: "BUSINESS", interval: "MONTH", amountMinor: 2_360_000, baseMinor: 2_000_000, taxMinor: 360_000, razorpayPlanId: "plan_Tvc97TN170jln4" },
  { planCode: "BUSINESS", interval: "YEAR", amountMinor: 28_320_000, baseMinor: 24_000_000, taxMinor: 4_320_000, razorpayPlanId: "plan_TvcBEI2cTJOFAs" },
  { planCode: "ENTERPRISE", interval: "MONTH", amountMinor: 3_540_000, baseMinor: 3_000_000, taxMinor: 540_000, razorpayPlanId: "plan_TvcE02k1frJswL" },
  { planCode: "ENTERPRISE", interval: "YEAR", amountMinor: 42_480_000, baseMinor: 36_000_000, taxMinor: 6_480_000, razorpayPlanId: "plan_TvcGQZNV9Ss9Nc" },
].map((price) => ({ ...price, currency: "INR", approved: true, approvalRef: "local-e2e-synthetic-price" }));

function localBillingPolicy() {
  return {
    checkoutEnabled: true,
    prices: localBillingPrices,
    intervals: { approved: true, decisionRef: "local-e2e-synthetic-intervals" },
    subscriptionTerm: { approved: true, decisionRef: "local-e2e-synthetic-term", cycleCounts: { MONTH: 12, YEAR: 1 } },
    trial: { approved: true, decisionRef: "local-e2e-synthetic-trial", enabled: true, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND" },
    renewal: { approved: true, decisionRef: "local-e2e-synthetic-renewal", retryAfterDays: [], gracePeriodDays: 0, restriction: "READ_ONLY" },
    cancellation: { approved: true, decisionRef: "local-e2e-synthetic-cancellation", effectiveTiming: "PERIOD_END", reactivationAllowed: true, retentionDays: 0 },
    tax: { approved: true, decisionRef: "local-e2e-synthetic-tax", pricingMode: "INCLUSIVE", placeOfSupplyRule: "SYNTHETIC_TEST_ONLY", taxRateSource: "SYNTHETIC_TEST_ONLY", complianceReference: "SYNTHETIC_TEST_ONLY" },
    invoice: { approved: true, decisionRef: "local-e2e-synthetic-invoice", issuer: "Synthetic BID MI Test Issuer", authoritativeDocument: "APPLICATION", numberingPolicy: "local-e2e-synthetic-series", complianceReference: "SYNTHETIC_TEST_ONLY" },
    planChanges: { approved: true, decisionRef: "local-e2e-synthetic-plan-change", effectiveTiming: "PERIOD_END", prorationTreatment: "NONE", overQuotaHandling: "BLOCK" },
    enterpriseSelfService: { approved: true, decisionRef: "local-e2e-synthetic-enterprise-contact-sales-only", enabled: false },
    entitlementActivation: { approved: true, decisionRef: "local-e2e-synthetic-entitlement", enabled: true },
    legacyOrganizationMapping: { approved: false, decisionRef: null },
  };
}

async function prepareLocalBillingE2E(connectionString, organizationId, buyerEmail, manifestPath, buyerSlug, buyerAccount) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 3000 });
  await client.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query(`SELECT id FROM organization_subscriptions WHERE "organizationId"=$1 LIMIT 1`, [organizationId]);
    if (existing.rowCount) throw new Error("Local billing E2E requires a fresh synthetic Buyer organization without prior subscriptions");
    await client.query(`UPDATE organizations SET "companyName"='Synthetic BID MI Buyer Ltd',"companyAddress"='1 Test Street',
      "companyCity"='Bengaluru',"companyState"='Karnataka',"companyPincode"='560001',"companyGstNumber"='29ABCDE1234F1Z5',
      "billingEmail"=$2,"billingEnforced"=true WHERE id=$1`, [organizationId, buyerEmail]);
    await client.query(`INSERT INTO billing_customers (id,"organizationId","contactEmail","createdAt","updatedAt")
      VALUES ($1,$2,$3,now(),now()) ON CONFLICT ("organizationId") DO UPDATE SET "contactEmail"=EXCLUDED."contactEmail","updatedAt"=now()`, [randomUUID(), organizationId, buyerEmail]);
    const baseOrganization = await client.query(`SELECT "planId" FROM organizations WHERE id=$1`, [organizationId]);
    const buyers = [{ planCode: "BASIC", interval: "MONTH", amountMinor: 1_180_000, baseMinor: 1_000_000, taxMinor: 180_000, razorpayPlanId: "plan_Tvc4oiPXLmRGAv", organizationId, slug: buyerSlug, account: buyerAccount }];
    for (const price of localBillingPrices.slice(1)) {
      const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
      const orgId = randomUUID(); const email = `local-e2e-${price.planCode.toLowerCase()}-${price.interval.toLowerCase()}-${suffix}@example.invalid`;
      const account = { email, password: randomBytes(24).toString("base64url") };
      const slug = `local-e2e-${price.planCode.toLowerCase()}-${price.interval.toLowerCase()}-${suffix}`;
      const userId = randomUUID();
      const passwordHash = await bcrypt.hash(account.password, 12);
      await client.query(`INSERT INTO organizations (id,name,slug,"planId","companyName","billingEnforced","updatedAt") VALUES ($1,$2,$3,$4,$2,true,now())`, [orgId, `Synthetic ${price.planCode} ${price.interval} Buyer`, slug, baseOrganization.rows[0].planId]);
      await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,$3,$4,'BUYER'::"UserRole",'PROCUREMENT_ADMIN'::"BuyerPermission",$5,now())`, [userId, email, `Synthetic ${price.planCode} Buyer`, passwordHash, orgId]);
      await client.query(`INSERT INTO billing_customers (id,"organizationId","contactEmail","createdAt","updatedAt") VALUES ($1,$2,$3,now(),now())`, [randomUUID(), orgId, email]);
      buyers.push({ ...price, organizationId: orgId, slug, account });
    }
    const lifecycleSuffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const lifecycleOrganizationId = randomUUID();
    const lifecycleAccount = { email: `local-e2e-lifecycle-${lifecycleSuffix}@example.invalid`, password: randomBytes(24).toString("base64url") };
    const lifecycleSlug = `local-e2e-lifecycle-${lifecycleSuffix}`;
    const lifecycleUserId = randomUUID();
    const lifecyclePasswordHash = await bcrypt.hash(lifecycleAccount.password, 12);
    await client.query(`INSERT INTO organizations (id,name,slug,"planId","companyName","billingEnforced","updatedAt") VALUES ($1,'Synthetic Lifecycle Buyer',$2,$3,'Synthetic Lifecycle Buyer Ltd',true,now())`, [lifecycleOrganizationId, lifecycleSlug, baseOrganization.rows[0].planId]);
    await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,'Synthetic Lifecycle Buyer',$3,'BUYER'::"UserRole",'PROCUREMENT_ADMIN'::"BuyerPermission",$4,now())`, [lifecycleUserId, lifecycleAccount.email, lifecyclePasswordHash, lifecycleOrganizationId]);
    await client.query(`INSERT INTO billing_customers (id,"organizationId","contactEmail","createdAt","updatedAt") VALUES ($1,$2,$3,now(),now())`, [randomUUID(), lifecycleOrganizationId, lifecycleAccount.email]);
    buyers.push({ lifecycle: true, organizationId: lifecycleOrganizationId, slug: lifecycleSlug, account: lifecycleAccount });
    const trialSuffix = randomUUID().replaceAll("-", "").slice(0, 12);
    const trialOrganizationId = randomUUID();
    const trialAccount = { email: `local-e2e-trial-${trialSuffix}@example.invalid`, password: randomBytes(24).toString("base64url") };
    const trialSlug = `local-e2e-trial-${trialSuffix}`;
    const trialUserId = randomUUID();
    const trialPasswordHash = await bcrypt.hash(trialAccount.password, 12);
    const onboardingPlan = await client.query(`SELECT id FROM plans WHERE code='ONBOARDING_PENDING' AND "isInternal"=true LIMIT 1`);
    if (!onboardingPlan.rowCount) throw new Error("The disposable trial Buyer requires the internal ONBOARDING_PENDING plan");
    await client.query(`INSERT INTO organizations (id,name,slug,"planId","companyName","billingEnforced","updatedAt") VALUES ($1,'Synthetic Trial Buyer',$2,$3,'Synthetic Trial Buyer Ltd',true,now())`, [trialOrganizationId, trialSlug, onboardingPlan.rows[0].id]);
    await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,'Synthetic Trial Buyer',$3,'BUYER'::"UserRole",'PROCUREMENT_ADMIN'::"BuyerPermission",$4,now())`, [trialUserId, trialAccount.email, trialPasswordHash, trialOrganizationId]);
    await client.query(`INSERT INTO billing_customers (id,"organizationId","contactEmail","createdAt","updatedAt") VALUES ($1,$2,$3,now(),now())`, [randomUUID(), trialOrganizationId, trialAccount.email]);
    buyers.push({ trial: true, organizationId: trialOrganizationId, slug: trialSlug, account: trialAccount });
    for (const price of localBillingPrices) {
      const plan = await client.query(`SELECT id FROM plans WHERE code=$1 AND "isInternal"=false LIMIT 1`, [price.planCode]);
      if (!plan.rowCount) throw new Error(`Disposable database has no ${price.planCode} plan`);
      await client.query(`UPDATE plans SET "isActive"=true,"publicationStatus"='PUBLIC' WHERE id=$1`, [plan.rows[0].id]);
      await client.query(`UPDATE plans SET "salesAssisted"=false WHERE id=$1`, [plan.rows[0].id]);
      await client.query(`UPDATE plan_prices SET "effectiveUntil"=now()-interval '1 millisecond'
        WHERE "planId"=$1 AND interval=$2::"BillingInterval" AND "isApproved"=true AND "effectiveFrom"<=now()
          AND ("effectiveUntil" IS NULL OR "effectiveUntil">now())`, [plan.rows[0].id, price.interval]);
      const version = await client.query(`SELECT COALESCE(MAX(version),0)::int+1 AS version FROM plan_prices WHERE "planId"=$1 AND interval=$2::"BillingInterval"`, [plan.rows[0].id, price.interval]);
      await client.query(`INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4::"BillingInterval",$5,$6,true,$7,now(),now(),now())`, [randomUUID(), plan.rows[0].id, version.rows[0].version, price.interval, price.currency, price.amountMinor, price.razorpayPlanId]);
    }
    for (let index = 0; index < buyers.length; index += 1) {
      const buyer = buyers[index];
      if (index > 0) await client.query(`UPDATE organizations SET "companyName"='Synthetic BID MI Buyer Ltd',"companyAddress"='1 Test Street',"companyCity"='Bengaluru',"companyState"='Karnataka',"companyPincode"='560001',"companyGstNumber"='29ABCDE1234F1Z5',"billingEmail"=$2 WHERE id=$1`, [buyer.organizationId, buyer.account.email]);
      await client.query(`INSERT INTO billing_tax_jurisdiction_policies (id,"organizationId","approvalRef",classification,"placeOfSupplyCode",treatment,"isApproved","effectiveFrom","createdAt","updatedAt") VALUES ($1,$2,$3,'SYNTHETIC_SERVICE','29','CGST_SGST',true,now(),now(),now())`, [randomUUID(), buyer.organizationId, `LOCAL-E2E-TAX-${buyer.organizationId}`]);
    }
    await client.query(`INSERT INTO billing_invoice_number_series (id,"approvalRef",prefix,"numberFormat","nextValue","isApproved","effectiveFrom","createdAt","updatedAt") VALUES ($1,'LOCAL-E2E-INVOICE-SERIES','BIDMI-LOCAL','{prefix}/{year}/{number}',1,true,now(),now(),now())`, [randomUUID()]);
    await writeFile(manifestPath, JSON.stringify(buyers), { mode: 0o600 });
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally { await client.end(); }
}

async function preparePhase2BillingDisplayFixtures(connectionString, expectedDatabase, expectedInstanceId) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 3000 });
  await client.connect();
  try {
    const identity = await client.query(`SELECT current_database() AS database, current_setting('bidmi.test_instance', true) AS "instanceId"`);
    if (identity.rows[0]?.database !== expectedDatabase || identity.rows[0]?.instanceId !== expectedInstanceId) {
      throw new Error("Refusing synthetic billing display fixtures: disposable database identity did not match the guarded runner");
    }
    await client.query("BEGIN");
    const plans = await client.query(`SELECT id,code FROM plans WHERE code=ANY($1::text[]) AND "isActive"=true AND "isInternal"=false AND "publicationStatus"='PUBLIC'`, [["BASIC", "BUSINESS", "ENTERPRISE"]]);
    const planIds = new Map(plans.rows.map((row) => [row.code, row.id]));
    if (planIds.size !== 3) throw new Error("The disposable Buyer billing display requires the existing public BASIC, BUSINESS, and ENTERPRISE plans");
    for (const price of localBillingPrices) {
      const planId = planIds.get(price.planCode);
      const current = await client.query(`SELECT id FROM plan_prices WHERE "planId"=$1 AND interval=$2::"BillingInterval" AND "isApproved"=true
        AND "effectiveFrom" IS NOT NULL AND "effectiveFrom"<=CURRENT_TIMESTAMP AND ("effectiveUntil" IS NULL OR "effectiveUntil">CURRENT_TIMESTAMP)`, [planId, price.interval]);
      if (current.rowCount) throw new Error(`Refusing to replace an existing synthetic billing display price for ${price.planCode}/${price.interval}`);
      const version = await client.query(`SELECT COALESCE(max(version),0)+1 AS version FROM plan_prices WHERE "planId"=$1 AND interval=$2::"BillingInterval"`, [planId, price.interval]);
      await client.query(`INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4::"BillingInterval",'INR',$5,true,$6,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`,
      [randomUUID(), planId, Number(version.rows[0].version), price.interval, price.amountMinor, price.razorpayPlanId]);
    }
    await client.query("COMMIT");
    process.stdout.write("PHASE2_SYNTHETIC_BILLING_DISPLAY_FIXTURES inserted 6 gross-price rows into the verified disposable database; provider mode remains disabled.\n");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally { await client.end(); }
}

async function prepareSyntheticTestModeEvidence(connectionString, platformAdminEmail) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 3000 });
  await client.connect();
  try {
    await client.query("BEGIN");
    for (const price of syntheticPlanPrices) {
      const plan = await client.query(`SELECT id FROM plans WHERE code=$1 AND "isInternal"=false LIMIT 1`, [price.planCode]);
      if (!plan.rowCount) throw new Error(`The disposable database lacks the ${price.planCode} plan fixture`);
      await client.query(`UPDATE plan_prices SET "effectiveUntil"=now()-interval '1 second'
        WHERE "planId"=$1 AND interval=$2::"BillingInterval" AND "isApproved"=true
          AND "effectiveFrom" IS NOT NULL AND "effectiveFrom"<=now() AND ("effectiveUntil" IS NULL OR "effectiveUntil">now())`, [plan.rows[0].id, price.interval]);
      const version = await client.query(`SELECT COALESCE(MAX(version),0)::int+1 AS version FROM plan_prices WHERE "planId"=$1 AND interval=$2::"BillingInterval"`, [plan.rows[0].id, price.interval]);
      const id = randomUUID();
      await client.query(`INSERT INTO plan_prices (id,"planId",version,interval,currency,"amountMinor","isApproved","razorpayPlanId","effectiveFrom","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4::"BillingInterval",$5,$6,true,$7,now(),now(),now())`, [id, plan.rows[0].id, version.rows[0].version, price.interval, price.currency, price.amountMinor, price.razorpayPlanId]);
    }
    const actor = await client.query(`SELECT id FROM users WHERE email=$1 AND role='PLATFORM_SUPER_ADMIN'::"UserRole" LIMIT 1`, [platformAdminEmail]);
    if (!actor.rowCount) throw new Error("The synthetic Platform Admin fixture is unavailable for billing audit records");
    const verificationFingerprint = createHash("sha256").update(JSON.stringify({
      scope: syntheticTestModeScope,
      keyId: "rzp_test_phase31_synthetic",
      activationApprovalRef: "phase31-synthetic-activation-approval-only",
      prices: ["BASIC:MONTH", "BASIC:YEAR", "BUSINESS:MONTH", "BUSINESS:YEAR", "ENTERPRISE:MONTH", "ENTERPRISE:YEAR"].map((key) => {
        const price = syntheticPlanPrices.find((item) => `${item.planCode}:${item.interval}` === key);
        return [key, price.razorpayPlanId, price.amountMinor, price.currency, price.approvalRef];
      }),
    })).digest("hex");
    await client.query(`INSERT INTO audit_logs (id,"organizationId","entityType","entityId",action,"performedByUserId",description,"changePayload","occurredAt")
      VALUES (gen_random_uuid()::text,NULL,'RazorpayTestProviderVerification',$1,'PlatformBilling.RazorpayTestProviderVerified',$2,
        'Synthetic provider-response fixture for disposable UI activation test',$3::jsonb,now())`, [syntheticTestModeScope, actor.rows[0].id, JSON.stringify({
      verified: true,
      verifiedVariants: ["BASIC:MONTH", "BASIC:YEAR", "BUSINESS:MONTH", "BUSINESS:YEAR", "ENTERPRISE:MONTH", "ENTERPRISE:YEAR"],
      environment: syntheticTestModeScope,
      approvalRef: syntheticExternalApprovalRef,
      verificationFingerprint,
      syntheticProviderResponse: true,
    })]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

const tempDirectory = await mkdtemp(path.join(workspaceRoot, ".phase31-pg-"));
const dataDirectory = path.join(tempDirectory, "data");
const fixturePath = path.join(tempDirectory, "phase14-test-accounts.json");
const capturePath = path.join(tempDirectory, "fake-email.jsonl");
const configPath = path.join(tempDirectory, ".env.test");
const instanceId = `phase10-${randomUUID()}`;
const phase14InstanceId = `phase14-${randomUUID()}`;
const databaseName = `bidmi_test_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const databaseUser = "bidmi_test_runner";
const dbPort = await reservePort();
const apiPort = await reservePort();
const webPort = await reservePort();
const connectionString = `postgresql://${databaseUser}@127.0.0.1:${dbPort}/${databaseName}`;
const logPath = path.join(tempDirectory, "api.log");
let pgStarted = false;
let apiChild;
let workerChild;
let viteChild;
let localFakeProvider;
let exitCode = 1;
let outputTail = "";

try {
  const init = await run(pgInit, ["-D", dataDirectory, "-U", databaseUser, "--auth-local=trust", "--auth-host=trust", "--encoding=UTF8", "--no-locale"]);
  if (init.code !== 0) throw new Error("Could not initialize the disposable PostgreSQL cluster");
  await writeFile(path.join(dataDirectory, "postgresql.conf"), `\nlisten_addresses='127.0.0.1'\nport=${dbPort}\ntimezone='UTC'\nlogging_collector=off\nlog_min_messages=warning\nbidmi.test_instance='${instanceId}'\n`, { flag: "a" });
  const start = await run(pgCtl, ["-D", dataDirectory, "-l", path.join(tempDirectory, "postgres.log"), "-w", "-t", "30", "start"]);
  if (start.code !== 0) throw new Error("Disposable PostgreSQL did not start");
  pgStarted = true;
  const admin = new Client({ connectionString: `postgresql://${databaseUser}@127.0.0.1:${dbPort}/postgres`, connectionTimeoutMillis: 3000 });
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    await admin.query(`ALTER DATABASE "${databaseName}" SET timezone TO 'UTC'`);
  } finally { await admin.end().catch(() => {}); }
  const timezoneCheck = new Client({ connectionString, connectionTimeoutMillis: 3000 });
  try {
    await timezoneCheck.connect();
    const timezone = await timezoneCheck.query("SHOW timezone");
    if (timezone.rows[0]?.TimeZone !== "UTC") throw new Error("Disposable PostgreSQL did not enforce UTC timestamp semantics");
  } finally { await timezoneCheck.end().catch(() => {}); }
  const control = await run(pgControl, ["-D", dataDirectory], { capture: true });
  const systemId = control.stdout.match(/Database system identifier:\s*(\d+)/)?.[1];
  if (control.code !== 0 || !systemId) throw new Error("Disposable PostgreSQL system identifier could not be verified");
  await writeFile(configPath, [
    "BIDMI_TEST_TARGET_KIND=DISPOSABLE_POSTGRES_CLUSTER", `BIDMI_TEST_DATABASE_URL=${connectionString}`,
    `BIDMI_TEST_EXPECTED_DATABASE=${databaseName}`, `BIDMI_TEST_EXPECTED_USER=${databaseUser}`,
    `BIDMI_TEST_EXPECTED_PORT=${dbPort}`, `BIDMI_TEST_EXPECTED_SYSTEM_ID=${systemId}`,
    `BIDMI_TEST_INSTANCE_ID=${instanceId}`, "BIDMI_TEST_NETWORK_ALLOWLIST=", "",
  ].join("\n"), { mode: 0o600 });

  const isolatedEnv = { ...environment, NODE_ENV: "test", BIDMI_TEST_CONFIG_FILE: configPath };
  let command = await run(process.execPath, [path.join(backendDirectory, "test/run-isolated.mjs"), "migrate-deploy"], { cwd: backendDirectory, env: isolatedEnv });
  if (command.code !== 0) throw new Error("Disposable database migration deployment failed");

  // The shared Phase 14 fixture seeder has its own disposable-marker namespace.
  // Keep the migration runner's phase10 marker intact, then rotate only this
  // owned cluster's marker before invoking that seeder.
  const stopped = await run(pgCtl, ["-D", dataDirectory, "-m", "fast", "-w", "-t", "30", "stop"]);
  if (stopped.code !== 0) throw new Error("Could not stop the owned disposable cluster to update its test marker");
  await writeFile(path.join(dataDirectory, "postgresql.conf"), `\nbidmi.test_instance='${phase14InstanceId}'\n`, { flag: "a" });
  const restarted = await run(pgCtl, ["-D", dataDirectory, "-l", path.join(tempDirectory, "postgres.log"), "-w", "-t", "30", "start"]);
  if (restarted.code !== 0) throw new Error("Could not restart the owned disposable cluster with its Phase 14 test marker");

  const setupEnv = {
    ...environment,
    NODE_ENV: "test",
    DATABASE_URL: connectionString,
    UPLOAD_BASE_DIR: path.join(tempDirectory, "uploads"),
    BIDMI_TEST_TARGET_KIND: "DISPOSABLE_POSTGRES_CLUSTER",
    BIDMI_TEST_DATABASE_URL: connectionString,
    BIDMI_TEST_EXPECTED_DATABASE: databaseName,
    BIDMI_TEST_EXPECTED_USER: databaseUser,
    BIDMI_TEST_EXPECTED_PORT: String(dbPort),
    BIDMI_TEST_EXPECTED_SYSTEM_ID: systemId,
    BIDMI_TEST_INSTANCE_ID: phase14InstanceId,
    BIDMI_TEST_NETWORK_ALLOWLIST: "",
    BIDMI_PHASE14_EXPECTED_DATABASE: databaseName,
    BIDMI_PHASE14_EXPECTED_USER: databaseUser,
    BIDMI_PHASE14_EXPECTED_PORT: String(dbPort),
    BIDMI_PHASE14_EXPECTED_SYSTEM_ID: systemId,
    BIDMI_PHASE14_INSTANCE_ID: phase14InstanceId,
    BIDMI_PHASE14_FIXTURE_FILE: fixturePath,
  };
  command = await run(process.execPath, [path.join(backendDirectory, "test/phase14-create-synthetic-fixtures.mjs")], { cwd: backendDirectory, env: setupEnv });
  if (command.code !== 0) throw new Error("Synthetic Buyer, Vendor and Platform fixture setup failed");
  const browserSeedEnv = { ...setupEnv, BIDMI_PHASE14_FIXTURE_FILE: fixturePath };
  command = await run(process.execPath, ["--import", "tsx", "test/phase31-seed-browser-fixtures.mts"], { cwd: backendDirectory, env: browserSeedEnv });
  if (command.code !== 0) throw new Error("Synthetic enforced-trial fixture setup failed");

  if (!process.env.BIDMI_PHASE31_ONLY_GROUP || ["iravya-procurement-po", "iravya-mixed-award"].includes(process.env.BIDMI_PHASE31_ONLY_GROUP)) {
    command = await run(process.execPath, [path.join(backendDirectory, "test/seed-iravya-demo.mjs")], { cwd: backendDirectory, env: setupEnv });
    if (command.code !== 0) throw new Error("Synthetic Iravya Procurement offer and PO fixture setup failed");
  }

  const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
  const apiUrl = `http://127.0.0.1:${apiPort}`;
  const frontendUrl = `http://127.0.0.1:${webPort}`;
  const workerEnv = {
    ...setupEnv,
    DATABASE_URL: connectionString,
    BILLING_MODE: "disabled",
    BILLING_PROVIDER_MODE: "disabled",
    BILLING_CONTROL_ENVIRONMENT: "phase31-disposable",
    BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "false",
    BILLING_RAZORPAY_TEST_APPROVED: "false",
    BILLING_RAZORPAY_WEBHOOK_ENABLED: "false",
    // This enables only the disposable Phase 31 test trial; provider checkout remains disabled.
    BILLING_ENTITLEMENT_BRIDGE_ENABLED: "true",
    BILLING_TRIAL_CATALOG_ENABLED: "true",
    BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(testOnlyPolicy(fixture.phase31Billing.planCode, fixture.phase31Billing.razorpayPlanId, fixture.phase31AutoTrial)),
    CUSTOMER_REGISTRATION_ENABLED: "true",
    // Registration checks that the durable outbox is enabled. Delivery stays
    // local because this runner starts the disposable fake-email worker below.
    EMAIL_OUTBOX_ENABLED: "true",
    FRONTEND_URL: frontendUrl,
    SMTP_HOST: "", SMTP_PORT: "", SMTP_USER: "", SMTP_PASS: "",
    RAZORPAY_KEY_ID: "", RAZORPAY_KEY_SECRET: "", RAZORPAY_WEBHOOK_SECRET: "",
    JWT_SECRET: randomBytes(48).toString("base64url"),
    JWT_REFRESH_SECRET: randomBytes(48).toString("base64url"),
    JWT_RESET_SECRET: randomBytes(48).toString("base64url"),
    JWT_MFA_PENDING_SECRET: randomBytes(48).toString("base64url"),
    MFA_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
    PORT: String(apiPort), HOST: "127.0.0.1", CORS_ORIGIN: frontendUrl,
    LOG_LEVEL: "error", APM_DSN: "", SENTRY_DSN: "",
    NODE_OPTIONS: `--require=${path.join(backendDirectory, "test/block-external-network.cjs")}`,
  };
  const apiTail = [];
  const apiFailures = [];
  const collectApi = (stream) => stream.setEncoding("utf8").on("data", (chunk) => {
    apiTail.push(chunk);
    if (apiTail.length > 40) apiTail.shift();
    if (chunk.includes("[database operation failed]") || chunk.includes("[unhandled error]")) {
      apiFailures.push(chunk.replace(/(secret|password|token)\s*[:=]\s*[^\s,]+/gi, (_match, key) => `${key}=[redacted]`));
      if (apiFailures.length > 5) apiFailures.shift();
    }
  });
  const getApiTail = () => apiTail.join("").replace(/(secret|password|token)\s*[:=]\s*[^\s,]+/gi, (_match, key) => `${key}=[redacted]`).slice(-2500);
  const startApi = async (runtimeEnv = workerEnv) => {
    apiTail.length = 0;
    apiChild = launch(process.execPath, ["--import", "tsx", "src/index.mts"], { cwd: backendDirectory, env: runtimeEnv, capture: true });
    collectApi(apiChild.stdout); collectApi(apiChild.stderr);
    await waitForHealth(apiUrl, apiChild, getApiTail);
  };
  const restartApi = async (runtimeEnv = workerEnv) => {
    if (apiChild && apiChild.exitCode === null && apiChild.signalCode === null) {
      const previous = apiChild;
      previous.kill("SIGTERM");
      await new Promise((resolve) => { const timer = setTimeout(resolve, 5000); previous.once("exit", () => { clearTimeout(timer); resolve(); }); });
    }
    await startApi(runtimeEnv);
  };
  await startApi();

  workerChild = launch(process.execPath, ["--import", "tsx", "test/phase31-fake-email-worker.mts"], { cwd: backendDirectory, env: { ...workerEnv, PHASE31_FAKE_EMAIL_CAPTURE: capturePath }, capture: true });
  workerChild.stdout.resume(); workerChild.stderr.resume();

  const playEnv = {
    ...workerEnv,
    PLAYWRIGHT_BASE_URL: frontendUrl,
    BIDMI_E2E_PORT: String(webPort),
    BIDMI_E2E_BACKEND_URL: apiUrl,
    PHASE14_API_BASE: `${apiUrl}/api/v1`,
    PHASE14_FIXTURE_FILE: fixturePath,
    PHASE19_FIXTURE_INDEX: "0",
    PHASE21_BILLING_STATE_DIRECTORY: path.join(tempDirectory, "billing-states"),
    PHASE31_FAKE_EMAIL_CAPTURE: capturePath,
    PHASE31_UPLOAD_BASE_DIR: workerEnv.UPLOAD_BASE_DIR,
    PHASE31_PLATFORM_ADMIN_STATE: path.join(tempDirectory, "phase14-platform-admin.json"),
  };
  const playwright = path.join(frontendDirectory, "node_modules/@playwright/test/cli.js");
  const specs = [
    ["phase31-real-registration", "e2e/phase31-real-registration.spec.js"],
    ["authenticated-local", "e2e/phase14-authenticated-local.spec.js"],
    ["authenticated-route-smoke", "e2e/authenticated-route-smoke.spec.js"],
    ["procurement-ui", "e2e/buyer-rfq-ui-lifecycle.spec.js"],
    ["procurement", "e2e/procurement-workflow.spec.js"],
    ["iravya-procurement-po", "--grep-invert", "three vendors quote separate items|three Vendor item costs", "e2e/iravya-procurement-po-lifecycle.spec.js"],
    ["iravya-mixed-award", "--grep", "three vendors quote separate items|three Vendor item costs", "e2e/iravya-procurement-po-lifecycle.spec.js"],
    ["pricing-and-public-plans", "e2e/phase9-pricing-responsive.spec.js", "e2e/public-plan-selection.spec.js"],
    ["vendor-portal", "e2e/vendor-portal.spec.js"],
    ["rate-limit-security", "e2e/phase31-rate-limit-security.spec.js"],
  ];
  const onlyGroup = process.env.BIDMI_PHASE31_ONLY_GROUP;
  const persistentUiExploration = process.env.BIDMI_PHASE2_PERSISTENT_UI === "1";
  const focusedPlanManagement = onlyGroup === "platform-plan-management";
  const focusedTestMode = onlyGroup === "platform-billing-test-mode";
  const focusedBuyerBilling = onlyGroup === "buyer-billing-management";
  const focusedLocalBilling = onlyGroup === "local-billing-e2e";
  const focusedPriceApproval = onlyGroup === "platform-billing-price-approval";
  const focusedProductionBundle = onlyGroup === "production-bundle";
  if (onlyGroup && !focusedPlanManagement && !focusedTestMode && !focusedBuyerBilling && !focusedLocalBilling && !focusedPriceApproval && !focusedProductionBundle && !specs.some(([name]) => name === onlyGroup)) {
    throw new Error("BIDMI_PHASE31_ONLY_GROUP must name an existing guarded Playwright group, buyer-billing-management, local-billing-e2e, platform-billing-price-approval, platform-plan-management, platform-billing-test-mode, or production-bundle");
  }
  if (persistentUiExploration) {
    // Explicit opt-in for the Phase 2 interactive UI review. The runner still
    // owns the disposable cluster, synthetic fixtures, API, fake email worker
    // and Vite process; SIGINT/SIGTERM follows the normal guarded cleanup path.
    const explorationEnv = {
      ...workerEnv,
      BILLING_PROVIDER_MODE: "disabled",
      BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "false",
      BILLING_RAZORPAY_TEST_APPROVED: "false",
      BILLING_RAZORPAY_WEBHOOK_ENABLED: "false",
      BILLING_ENTITLEMENT_BRIDGE_ENABLED: "false",
      BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify({
        ...localBillingPolicy(),
        checkoutEnabled: false,
        trial: { approved: true, decisionRef: "phase2-synthetic-no-initial-trial", enabled: false, durationDays: null, perOrganizationLimit: null, paymentMethodRequired: null, postExpiryBehavior: null },
        enterpriseSelfService: { approved: true, decisionRef: "phase2-synthetic-enterprise-contact-sales-only", enabled: false },
      }),
    };
    await restartApi(explorationEnv);
    viteChild = launch(process.execPath, [path.join(frontendDirectory, "e2e/run-safe-vite.mjs")], { cwd: frontendDirectory, env: playEnv });
    await waitForFrontend(frontendUrl, viteChild);
    const mfaSetup = await run(process.execPath, [path.join(frontendDirectory, "node_modules/@playwright/test/cli.js"), "test", "e2e/phase14-authenticated-local.spec.js", "--trace=retain-on-failure", "--reporter=list"], {
      cwd: frontendDirectory,
      env: { ...playEnv, PLAYWRIGHT_NO_WEB_SERVER: "1", PLAYWRIGHT_OUTPUT_DIR: path.join(browserArtifactRoot, "phase2-auth-setup") },
      capture: true,
    });
    process.stdout.write(mfaSetup.stdout);
    if (mfaSetup.stderr) process.stderr.write(mfaSetup.stderr);
    if (mfaSetup.code !== 0) throw new Error("Existing guarded authenticated flow could not initialize the synthetic Platform Admin MFA session");
    // Preserve the existing MFA/bootstrap assertions against a clean billing
    // catalog; add display-only plan prices only after that suite has finished.
    await preparePhase2BillingDisplayFixtures(connectionString, databaseName, phase14InstanceId);
    // MFA bootstrap exercises several real login paths; reset only this owned
    // API process so subsequent independent state creation starts with the
    // application's normal, unchanged rate limit.
    await restartApi(explorationEnv);
    const stateDirectory = path.join(tempDirectory, "phase2-ui-states");
    const stateResult = await run(process.execPath, [path.join(frontendDirectory, "e2e/create-billing-storage-states.mjs")], {
      cwd: frontendDirectory,
      env: { ...playEnv, PHASE21_BILLING_STATE_DIRECTORY: stateDirectory },
      capture: true,
    });
    process.stdout.write(stateResult.stdout);
    if (stateResult.code !== 0) throw new Error(`Could not create authenticated UI exploration sessions: ${stateResult.stderr}`);
    const runtimeDirectory = path.join(frontendDirectory, "test-results", `phase2-ui-action-${new Date().toISOString().replaceAll(":", "-")}`);
    await import("node:fs/promises").then(({ mkdir }) => mkdir(runtimeDirectory, { recursive: true }));
    const runtimePath = path.join(runtimeDirectory, "runtime.json");
    await writeFile(runtimePath, JSON.stringify({
      database: { name: databaseName, user: databaseUser, host: "127.0.0.1", port: dbPort, systemIdentifier: systemId, migrations: 101, disposable: true },
      apiUrl, frontendUrl, fixturePath, stateDirectory, artifactDirectory: runtimeDirectory,
      roles: ["Buyer", "Vendor", "Iravya Vendor", "Platform Admin"],
      billing: { providerMode: "disabled", checkoutEnabled: false, webhookEnabled: false, pricesAreSyntheticFixtures: true },
    }, null, 2));
    process.stdout.write(`PHASE2_UI_RUNTIME ${JSON.stringify({ runtimePath, apiUrl, frontendUrl, database: { name: databaseName, port: dbPort, systemIdentifier: systemId, migrations: 101, disposable: true }, stateDirectory, providerMode: "disabled", checkoutEnabled: false })}\n`);
    process.stdout.write("Persistent isolated UI environment ready. Send Ctrl+C to stop owned services and disposable PostgreSQL.\n");
    exitCode = await new Promise((resolve) => {
      const stop = () => resolve(0);
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
    });
  }
  if (!persistentUiExploration) {
  let localBillingRuntimeEnv;
  if (focusedLocalBilling) {
    const fakePort = await reservePort();
    const fakeKeyId = `rzp_test_local_${randomUUID().replaceAll("-", "")}`;
    const fakeKeySecret = randomBytes(32).toString("base64url");
    const webhookSecret = randomBytes(32).toString("base64url");
    localFakeProvider = await startDeterministicRazorpayFake({ port: fakePort, keyId: fakeKeyId, keySecret: fakeKeySecret });
    await prepareLocalBillingE2E(connectionString, fixture.organization.id, fixture.buyer.email, path.join(tempDirectory, "local-billing-buyers.json"), fixture.organization.slug, fixture.buyer);
    localBillingRuntimeEnv = {
      ...workerEnv,
      BILLING_MODE: "test",
      BIDMI_TEST_DATABASE_URL: connectionString,
      BIDMI_TEST_EXPECTED_DATABASE: databaseName,
      BIDMI_TEST_EXPECTED_PORT: String(dbPort),
      BIDMI_TEST_FAKE_PROVIDER_PORT: String(fakePort),
      BIDMI_LOCAL_BILLING_FAKE_PROVIDER: "enabled",
      BIDMI_LOCAL_BILLING_FAKE_PROVIDER_URL: localFakeProvider.baseUrl,
      BILLING_CONTROL_ENVIRONMENT: "phase31-local-fake-provider",
      BILLING_PROVIDER_MODE: "razorpay_test",
      BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "true",
      BILLING_RAZORPAY_TEST_APPROVED: "true",
      BILLING_RAZORPAY_TEST_APPROVAL_REF: "LOCAL-SYNTHETIC-ONLY",
      BILLING_RAZORPAY_TEST_ACTIVATION_APPROVAL_REF: "LOCAL-SYNTHETIC-ONLY",
      BILLING_RAZORPAY_WEBHOOK_ENABLED: "true",
      BILLING_ENTITLEMENT_BRIDGE_ENABLED: "true",
      BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(localBillingPolicy()),
      RAZORPAY_KEY_ID: fakeKeyId,
      RAZORPAY_KEY_SECRET: fakeKeySecret,
      RAZORPAY_WEBHOOK_SECRET: webhookSecret,
      RAZORPAY_ACCOUNT_ID: "acc_localsynthetic",
      BILLING_INVOICE_INTEGRATION_ENABLED: "true",
      BILLING_INVOICE_TAX_APPROVED: "true",
      BILLING_INVOICE_PRICING_MODE: "INCLUSIVE",
      BILLING_INVOICE_TAX_APPROVAL_REF: "LOCAL-SYNTHETIC-ONLY",
      BILLING_INVOICE_TAX_RATE_BPS: "1800",
      BILLING_INVOICE_TAX_RATE_SOURCE: "LOCAL-SYNTHETIC-ONLY",
      BILLING_INVOICE_TAX_COMPLIANCE_REF: "LOCAL-SYNTHETIC-ONLY",
      BILLING_INVOICE_APPROVED: "true",
      BILLING_INVOICE_APPROVAL_REF: "LOCAL-SYNTHETIC-ONLY",
      BILLING_INVOICE_ISSUER_LEGAL_NAME: "Synthetic BID MI Test Issuer",
      BILLING_INVOICE_NUMBERING_APPROVAL_REF: "LOCAL-E2E-INVOICE-SERIES",
      BILLING_INVOICE_COMPLIANCE_REF: "LOCAL-SYNTHETIC-ONLY",
      BILLING_INVOICE_AUTHORITATIVE_DOCUMENT: "APPLICATION",
      BILLING_INVOICE_SUPPLIER_APPROVED: "true",
      BILLING_INVOICE_SUPPLIER_LEGAL_NAME: "Synthetic BID MI Test Issuer",
      BILLING_INVOICE_SUPPLIER_ADDRESS: "1 Test Supplier Street, Bengaluru",
      BILLING_INVOICE_SUPPLIER_STATE_CODE: "29",
      BILLING_INVOICE_SUPPLIER_GSTIN: "29ABCDE1234F1Z5",
      BILLING_INVOICE_STORAGE_DIR: path.join(tempDirectory, "private-invoices"),
    };
  }
  const results = [];
  for (const [name, ...files] of specs) {
    if (onlyGroup && name !== onlyGroup && !((focusedPlanManagement || focusedTestMode || focusedBuyerBilling) && name === "authenticated-local")) continue;
    // Start a clean test-process rate-limit window between independent identity
    // groups. The configured rate limits remain enabled and unchanged.
    if (name.startsWith("procurement") || name.startsWith("iravya-") || name === "authenticated-route-smoke" || name === "rate-limit-security") await restartApi();
    process.stdout.write(`\n=== Phase 31 Playwright group: ${name} ===\n`);
    const testRuns = name === "authenticated-local"
      ? [
          { label: "authenticated-local-portals", args: ["--grep-invert", "Platform Admin"] },
          { label: "authenticated-local-platform-admin", args: ["--grep", "Platform Admin"], restart: true },
        ]
      : [{ label: name, args: [] }];
    let groupPassed = 0;
    let groupFailed = 0;
    let groupSkipped = 0;
    let groupCode = 0;
    for (const runSpec of testRuns) {
      if (runSpec.restart) await restartApi();
      const result = await runBrowserGroup(playwright, ["test", ...files, ...runSpec.args], runSpec.label, playEnv);
      process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      const summary = [...result.stdout.matchAll(/(\d+) passed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const failures = [...result.stdout.matchAll(/(\d+) failed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const skips = [...result.stdout.matchAll(/(\d+) skipped/g)].at(-1)?.[1];
      groupPassed += Number(summary ?? 0);
      groupFailed += Number(failures ?? 0);
      groupSkipped += Number(skips ?? 0);
      if (result.code !== 0) groupCode = result.code;
      if (result.code !== 0) process.stderr.write(`Disposable API diagnostics for ${runSpec.label}: ${apiFailures.join("") || getApiTail()}\n`);
    }
    results.push({ name, code: groupCode, passed: groupPassed, failed: groupFailed, skipped: groupSkipped });
  }

  if (!onlyGroup || focusedPlanManagement || focusedTestMode || focusedBuyerBilling || focusedLocalBilling || focusedPriceApproval || focusedProductionBundle) {
  if (!focusedProductionBundle) {
  const billingStateDirectory = path.join(tempDirectory, "billing-states");
  await restartApi(localBillingRuntimeEnv ?? workerEnv);
  viteChild = launch(process.execPath, [path.join(frontendDirectory, "e2e/run-safe-vite.mjs")], { cwd: frontendDirectory, env: playEnv });
  await waitForFrontend(frontendUrl, viteChild);
    if (focusedPriceApproval) {
      process.stdout.write("\n=== Guarded MFA enrollment for synthetic Platform Admin identities ===\n");
      const enrollment = await runBrowserGroup(playwright, ["test", "e2e/phase14-authenticated-local.spec.js", "--grep", "real Platform Admin enrolls MFA and can inspect Core billing"], "price-approval-mfa-enrollment", { ...playEnv, PLAYWRIGHT_NO_WEB_SERVER: "1" });
      process.stdout.write(enrollment.stdout);
      if (enrollment.stderr) process.stderr.write(enrollment.stderr);
      if (enrollment.code !== 0) throw new Error("Guarded Platform Admin MFA enrollment failed before price approval E2E");
      await restartApi(workerEnv);
    }
  const billingStates = await run(process.execPath, [path.join(frontendDirectory, "e2e/create-billing-storage-states.mjs")], {
    cwd: frontendDirectory,
    env: {
      ...playEnv,
      PHASE21_BILLING_STATE_DIRECTORY: billingStateDirectory,
      LOCAL_BILLING_E2E_BUYERS_FILE: focusedLocalBilling ? path.join(tempDirectory, "local-billing-buyers.json") : undefined,
      PHASE31_SKIP_PLATFORM_STATE: focusedLocalBilling ? "1" : "0",
      PHASE5_PLATFORM_APPROVAL_STATES: focusedPriceApproval ? "1" : "0",
      PHASE31_BUYER_STATES_ONLY: focusedLocalBilling ? "1" : "0",
      PHASE31_BUYER_ADMIN_ONLY: focusedLocalBilling ? "1" : "0",
    },
    capture: true,
  });
  process.stdout.write(billingStates.stdout);
  if (billingStates.code === 0) {
    const billingEnv = {
      ...playEnv,
      PLAYWRIGHT_NO_WEB_SERVER: "1",
      PLAYWRIGHT_BILLING_BUYER_STATE: path.join(billingStateDirectory, "buyer-admin.json"),
      PLAYWRIGHT_BILLING_BUYER_STAFF_STATE: path.join(billingStateDirectory, "buyer-staff.json"),
      PLAYWRIGHT_BILLING_VENDOR_STATE: path.join(billingStateDirectory, "vendor.json"),
      PLAYWRIGHT_BILLING_TRIAL_BUYER_STATE: path.join(billingStateDirectory, "trial-buyer.json"),
      PLAYWRIGHT_BILLING_LEGACY_BUYER_STATE: path.join(billingStateDirectory, "legacy-buyer.json"),
      PLAYWRIGHT_BILLING_PLATFORM_STATE: path.join(billingStateDirectory, "platform-admin.json"),
      PLAYWRIGHT_BILLING_FOREIGN_OPERATION_ID: String(fixture.foreignCheckoutOperationId),
    };
    if (focusedPriceApproval) {
      billingEnv.PLAYWRIGHT_BILLING_SUBMITTER_STATE = path.join(billingStateDirectory, "platform-submitter.json");
      billingEnv.PLAYWRIGHT_BILLING_REVIEWER_STATE = path.join(billingStateDirectory, "platform-reviewer.json");
      billingEnv.PLAYWRIGHT_BILLING_BUYER_STATE = path.join(billingStateDirectory, "buyer-admin.json");
      const approvalPolicy = {
        ...localBillingPolicy(),
        checkoutEnabled: false,
        prices: localBillingPrices.map((price) => ({ ...price,
          approvalRef: "docs/billing/BIDMI_RAZORPAY_TEST_MODE_COMMERCIAL_APPROVAL_2026-11-06.md" })),
        enterpriseSelfService: { approved: true, decisionRef: "phase31-synthetic-contact-sales-only", enabled: false },
      };
      const approvalRuntime = {
        ...workerEnv,
        BILLING_CONTROL_ENVIRONMENT: "phase31-price-approval-test-only",
        BILLING_PROVIDER_MODE: "razorpay_test",
        BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "false",
        BILLING_RAZORPAY_TEST_APPROVED: "false",
        BILLING_RAZORPAY_WEBHOOK_ENABLED: "false",
        BILLING_ENTITLEMENT_BRIDGE_ENABLED: "false",
        BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED: "true",
        BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF: "docs/billing/BIDMI_RAZORPAY_TEST_MODE_OWNER_AUTHORIZATION.md",
        BILLING_COMMERCIAL_POLICY_JSON: JSON.stringify(approvalPolicy),
        RAZORPAY_KEY_ID: "rzp_test_phase31_price_approval",
        RAZORPAY_KEY_SECRET: randomBytes(32).toString("base64url"),
        RAZORPAY_ACCOUNT_ID: "acc_phase31synthetic",
      };
      await restartApi(approvalRuntime);
      process.stdout.write("\n=== Synthetic six-plan maker-checker and local provider-link E2E (no provider calls) ===\n");
      const priceApprovalEnv = {
        ...billingEnv,
        PHASE5_BILLING_APPROVAL_E2E: "1",
        PLAYWRIGHT_BILLING_SUBMITTER_STATE: path.join(billingStateDirectory, "platform-submitter.json"),
        PLAYWRIGHT_BILLING_REVIEWER_STATE: path.join(billingStateDirectory, "platform-reviewer.json"),
        PLAYWRIGHT_BILLING_BUYER_STATE: path.join(billingStateDirectory, "buyer-admin.json"),
        PHASE14_API_BASE: `${apiUrl}/api/v1`,
      };
      const approvalResult = await runBrowserGroup(playwright, ["test", "e2e/platform-billing-price-approval.integration.spec.js"], "platform-billing-price-approval", priceApprovalEnv);
      process.stdout.write(approvalResult.stdout);
      if (approvalResult.stderr) process.stderr.write(approvalResult.stderr);
      const approvalPassed = [...approvalResult.stdout.matchAll(/(\d+) passed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const approvalFailed = [...approvalResult.stdout.matchAll(/(\d+) failed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const approvalSkipped = [...approvalResult.stdout.matchAll(/(\d+) skipped/g)].at(-1)?.[1];
      results.push({ name: "platform-billing-price-approval", code: approvalResult.code, passed: Number(approvalPassed ?? 0), failed: Number(approvalFailed ?? 0), skipped: Number(approvalSkipped ?? 0) });
      await restartApi(workerEnv);
    }
    if (!focusedPlanManagement && !focusedTestMode && !focusedLocalBilling && !focusedPriceApproval) {
      process.stdout.write("\n=== Phase 31 Playwright group: authenticated-billing-management ===\n");
      const billingGroupName = focusedBuyerBilling ? "buyer-billing-management" : "authenticated-billing-management";
      const result = await runBrowserGroup(playwright, ["test", "e2e/billing-management.spec.js"], billingGroupName, billingEnv);
      process.stdout.write(result.stdout);
      if (result.stderr) process.stderr.write(result.stderr);
      const summary = [...result.stdout.matchAll(/(\d+) passed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const failures = [...result.stdout.matchAll(/(\d+) failed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const skips = [...result.stdout.matchAll(/(\d+) skipped/g)].at(-1)?.[1];
      results.push({ name: billingGroupName, code: result.code, passed: Number(summary ?? 0), failed: Number(failures ?? 0), skipped: Number(skips ?? 0) });
    }

    if (!focusedTestMode && !focusedBuyerBilling && !focusedLocalBilling && !focusedPriceApproval) {
      process.stdout.write("\n=== Phase 43 Playwright group: platform-plan-management ===\n");
      const planManagement = await runBrowserGroup(playwright, ["test", "e2e/plan-management.spec.js"], "platform-plan-management", billingEnv);
      process.stdout.write(planManagement.stdout);
      if (planManagement.stderr) process.stderr.write(planManagement.stderr);
      const planPassed = [...planManagement.stdout.matchAll(/(\d+) passed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const planFailed = [...planManagement.stdout.matchAll(/(\d+) failed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const planSkipped = [...planManagement.stdout.matchAll(/(\d+) skipped/g)].at(-1)?.[1];
      results.push({ name: "platform-plan-management", code: planManagement.code, passed: Number(planPassed ?? 0), failed: Number(planFailed ?? 0), skipped: Number(planSkipped ?? 0) });
    }

    if (!focusedPlanManagement && !focusedLocalBilling && !focusedPriceApproval && (!onlyGroup || focusedTestMode)) {
      process.stdout.write("\n=== Phase 44 Playwright group: synthetic Test Mode activation and disable ===\n");
      await prepareSyntheticTestModeEvidence(connectionString, fixture.platformAdmin.email);
      const syntheticPolicy = JSON.stringify(syntheticTestModePolicy());
      const syntheticRuntimeEnv = {
        ...workerEnv,
        BILLING_MODE: "test",
        BILLING_CONTROL_ENVIRONMENT: syntheticTestModeScope,
        BILLING_PROVIDER_MODE: "razorpay_test",
        BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED: "true",
        BILLING_RAZORPAY_TEST_APPROVED: "true",
        BILLING_RAZORPAY_TEST_APPROVAL_REF: "phase31-synthetic-commercial-approval-only",
        BILLING_RAZORPAY_TEST_ACTIVATION_APPROVAL_REF: "phase31-synthetic-activation-approval-only",
        BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED: "false",
        BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF: syntheticExternalApprovalRef,
        BILLING_RAZORPAY_WEBHOOK_ENABLED: "true",
        BILLING_RAZORPAY_WEBHOOK_HTTPS_VERIFIED: "true",
        BILLING_RAZORPAY_WEBHOOK_HTTPS_APPROVAL_REF: "phase31-synthetic-webhook-approval-only",
        BILLING_RAZORPAY_TEST_OPERATIONAL_GATES_VERIFIED: "true",
        BILLING_RAZORPAY_TEST_OPERATIONAL_APPROVAL_REF: "phase31-synthetic-operations-approval-only",
        BILLING_ENTITLEMENT_BRIDGE_ENABLED: "true",
        BILLING_COMMERCIAL_POLICY_JSON: syntheticPolicy,
        RAZORPAY_KEY_ID: "rzp_test_phase31_synthetic",
        RAZORPAY_KEY_SECRET: "phase31-synthetic-provider-secret",
        RAZORPAY_WEBHOOK_SECRET: "phase31-synthetic-webhook-secret",
        RAZORPAY_ACCOUNT_ID: "acc_localsynthetic",
      };
      await restartApi(syntheticRuntimeEnv);
      const syntheticBillingEnv = {
        ...billingEnv,
        PLAYWRIGHT_BILLING_PLATFORM_STATE: path.join(billingStateDirectory, "platform-admin.json"),
      };
      const syntheticBrowser = await runBrowserGroup(playwright, ["test", "e2e/billing-test-mode-activation.spec.js"], "synthetic-test-mode-activation", syntheticBillingEnv);
      process.stdout.write(syntheticBrowser.stdout);
      if (syntheticBrowser.stderr) process.stderr.write(syntheticBrowser.stderr);
      const syntheticPassed = [...syntheticBrowser.stdout.matchAll(/(\d+) passed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const syntheticFailed = [...syntheticBrowser.stdout.matchAll(/(\d+) failed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const syntheticSkipped = [...syntheticBrowser.stdout.matchAll(/(\d+) skipped/g)].at(-1)?.[1];
      results.push({ name: "synthetic-test-mode-activation", code: syntheticBrowser.code, passed: Number(syntheticPassed ?? 0), failed: Number(syntheticFailed ?? 0), skipped: Number(syntheticSkipped ?? 0) });
      await restartApi(workerEnv);
    }
    if (focusedLocalBilling) {
      process.stdout.write("\n=== Local deterministic checkout-to-invoice Buyer E2E ===\n");
      const localBillingEnv = {
        ...billingEnv,
        PLAYWRIGHT_LOCAL_BILLING_BUYER_STATES_DIR: billingStateDirectory,
        PLAYWRIGHT_LOCAL_BILLING_WEBHOOK_SECRET: localBillingRuntimeEnv.RAZORPAY_WEBHOOK_SECRET,
        PLAYWRIGHT_LOCAL_BILLING_FAKE_URL: localFakeProvider.baseUrl.replace(/\/v1$/, ""),
        PLAYWRIGHT_LOCAL_BILLING_LIFECYCLE_STATE: path.join(billingStateDirectory, "buyer-lifecycle.json"),
        PLAYWRIGHT_LOCAL_BILLING_TRIAL_STATE: path.join(billingStateDirectory, "buyer-trial.json"),
        LOCAL_BILLING_E2E_ARTIFACT_DIR: path.join(browserArtifactRoot, "local-billing-e2e"),
      };
      const buyers = JSON.parse(await readFile(path.join(tempDirectory, "local-billing-buyers.json"), "utf8"));
      const localTotals = { code: 0, passed: 0, failed: 0, skipped: 0 };
      const selectedPlans = process.env.BIDMI_LOCAL_BILLING_ONLY_PLAN?.split(",").map((value) => value.trim()).filter(Boolean);
      const planBuyers = process.env.BIDMI_LOCAL_BILLING_ONLY_LIFECYCLE === "true" ? [] : buyers.filter((entry) => !entry.lifecycle && !entry.trial &&
        (!selectedPlans?.length || selectedPlans.includes(`${entry.planCode} ${entry.interval}`)));
      for (const [buyerIndex, buyer] of planBuyers.entries()) {
        // Each journey gets a fresh API process/rate-limit window while retaining
        // the same disposable database and fake provider state. The first
        // journey already has a fresh API process from local billing setup.
        if (buyerIndex > 0) await restartApi(localBillingRuntimeEnv);
        const caseName = `${buyer.planCode} ${buyer.interval}`;
        const localBillingResult = await runBrowserGroup(playwright, ["test", "e2e/local-billing-e2e.spec.js", "--grep", `${caseName}:`], `local-billing-${caseName.toLowerCase().replaceAll(" ", "-")}`, localBillingEnv);
        process.stdout.write(localBillingResult.stdout);
        if (localBillingResult.stderr) process.stderr.write(localBillingResult.stderr);
        const localPassed = [...localBillingResult.stdout.matchAll(/(\d+) passed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
        const localFailed = [...localBillingResult.stdout.matchAll(/(\d+) failed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
        const localSkipped = [...localBillingResult.stdout.matchAll(/(\d+) skipped/g)].at(-1)?.[1];
        results.push({ name: `local-billing-${caseName.toLowerCase().replaceAll(" ", "-")}`, code: localBillingResult.code, passed: Number(localPassed ?? 0), failed: Number(localFailed ?? 0), skipped: Number(localSkipped ?? 0) });
        localTotals.code ||= localBillingResult.code;
        localTotals.passed += Number(localPassed ?? 0); localTotals.failed += Number(localFailed ?? 0); localTotals.skipped += Number(localSkipped ?? 0);
      }
      if (planBuyers.length > 0) await restartApi(localBillingRuntimeEnv);
      const lifecycleResult = await runBrowserGroup(playwright, ["test", "e2e/local-billing-lifecycle.spec.js"], "local-billing-lifecycle", localBillingEnv);
      process.stdout.write(lifecycleResult.stdout);
      if (lifecycleResult.stderr) process.stderr.write(lifecycleResult.stderr);
      const lifecyclePassed = [...lifecycleResult.stdout.matchAll(/(\d+) passed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const lifecycleFailed = [...lifecycleResult.stdout.matchAll(/(\d+) failed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const lifecycleSkipped = [...lifecycleResult.stdout.matchAll(/(\d+) skipped/g)].at(-1)?.[1];
      results.push({ name: "local-billing-lifecycle", code: lifecycleResult.code, passed: Number(lifecyclePassed ?? 0), failed: Number(lifecycleFailed ?? 0), skipped: Number(lifecycleSkipped ?? 0) });
      localTotals.code ||= lifecycleResult.code;
      localTotals.passed += Number(lifecyclePassed ?? 0); localTotals.failed += Number(lifecycleFailed ?? 0); localTotals.skipped += Number(lifecycleSkipped ?? 0);
      if (lifecycleResult.code === 0) {
        const lifecycleBuyer = buyers.find((entry) => entry.lifecycle);
        const audit = new Client({ connectionString, connectionTimeoutMillis: 3000 });
        await audit.connect();
        try {
          const evidence = await audit.query(`SELECT s.status::text AS status,
            (SELECT count(*)::int FROM payment_transactions p WHERE p."organizationId"=$1 AND p.status='FAILED') AS "failedPayments",
            (SELECT count(*)::int FROM billing_invoices i WHERE i."organizationId"=$1) AS invoices,
            (SELECT count(*)::int FROM email_outbox e WHERE e."organizationId"=$1 AND e.template='SUBSCRIPTION_ACTIVATED') AS "activationEmails"
            FROM organization_subscriptions s WHERE s."organizationId"=$1`, [lifecycleBuyer.organizationId]);
          const row = evidence.rows[0];
          if (evidence.rowCount !== 1 || row.status !== "PAST_DUE" || row.failedPayments !== 1 || row.invoices !== 0 || row.activationEmails !== 0) {
            throw new Error(`Failed-payment persisted invariants did not match: ${JSON.stringify(row ?? null)}`);
          }
          process.stdout.write(`LOCAL_BILLING_FAILURE_PERSISTED ${JSON.stringify(row)}\n`);
        } finally { await audit.end(); }
      }
      const trialResult = await runBrowserGroup(playwright, ["test", "e2e/local-billing-trial.spec.js"], "local-billing-trial", localBillingEnv);
      process.stdout.write(trialResult.stdout);
      if (trialResult.stderr) process.stderr.write(trialResult.stderr);
      const trialPassed = [...trialResult.stdout.matchAll(/(\d+) passed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const trialFailed = [...trialResult.stdout.matchAll(/(\d+) failed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
      const trialSkipped = [...trialResult.stdout.matchAll(/(\d+) skipped/g)].at(-1)?.[1];
      results.push({ name: "local-billing-trial", code: trialResult.code, passed: Number(trialPassed ?? 0), failed: Number(trialFailed ?? 0), skipped: Number(trialSkipped ?? 0) });
      localTotals.code ||= trialResult.code;
      localTotals.passed += Number(trialPassed ?? 0); localTotals.failed += Number(trialFailed ?? 0); localTotals.skipped += Number(trialSkipped ?? 0);
      if (trialResult.code === 0) {
        const trialBuyer = buyers.find((entry) => entry.trial);
        const expireTrial = await run(process.execPath, ["--import", "tsx", path.join(backendDirectory, "test/expire-local-billing-trial.mts"), trialBuyer.organizationId], {
          cwd: backendDirectory, env: setupEnv, capture: true,
        });
        process.stdout.write(expireTrial.stdout);
        if (expireTrial.stderr) process.stderr.write(expireTrial.stderr);
        results.push({ name: "local-billing-trial-expiry-job", code: expireTrial.code, passed: expireTrial.code === 0 ? 1 : 0, failed: expireTrial.code === 0 ? 0 : 1, skipped: 0 });
        localTotals.code ||= expireTrial.code;
        if (expireTrial.code === 0) {
          localTotals.passed += 1;
          const expiredResult = await runBrowserGroup(playwright, ["test", "e2e/local-billing-trial-expired.spec.js"], "local-billing-trial-expired", localBillingEnv);
          process.stdout.write(expiredResult.stdout);
          if (expiredResult.stderr) process.stderr.write(expiredResult.stderr);
          const expiredPassed = [...expiredResult.stdout.matchAll(/(\d+) passed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
          const expiredFailed = [...expiredResult.stdout.matchAll(/(\d+) failed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
          const expiredSkipped = [...expiredResult.stdout.matchAll(/(\d+) skipped/g)].at(-1)?.[1];
          results.push({ name: "local-billing-trial-expired", code: expiredResult.code, passed: Number(expiredPassed ?? 0), failed: Number(expiredFailed ?? 0), skipped: Number(expiredSkipped ?? 0) });
          localTotals.code ||= expiredResult.code;
          localTotals.passed += Number(expiredPassed ?? 0); localTotals.failed += Number(expiredFailed ?? 0); localTotals.skipped += Number(expiredSkipped ?? 0);
        } else {
          localTotals.failed += 1;
        }
      } else {
        localTotals.failed += 1;
      }
      if (localTotals.code === 0) {
        const audit = new Client({ connectionString, connectionTimeoutMillis: 3000 });
        await audit.connect();
        try {
          const buyers = JSON.parse(await readFile(path.join(tempDirectory, "local-billing-buyers.json"), "utf8"));
          for (const buyer of buyers.filter((entry) => !entry.lifecycle && !entry.trial &&
            process.env.BIDMI_LOCAL_BILLING_ONLY_LIFECYCLE !== "true" &&
            (!process.env.BIDMI_LOCAL_BILLING_ONLY_PLAN || `${entry.planCode} ${entry.interval}` === process.env.BIDMI_LOCAL_BILLING_ONLY_PLAN))) {
            const eventId = `evt_local_${buyer.planCode}_${buyer.interval}`.toLowerCase();
            const expectedAmount = buyer.amountMinor; const expectedBase = buyer.baseMinor; const expectedTax = buyer.taxMinor;
            const persisted = await audit.query(`SELECT e.status::text AS "eventStatus",i.id AS "invoiceId",i."documentStorageKey",i."documentSha256",i."subtotalMinor",i."taxMinor",i."totalMinor",
              (SELECT count(*)::int FROM payment_transactions p WHERE p."organizationId"=$1) AS "paymentCount",
              (SELECT count(*)::int FROM billing_invoices x WHERE x."organizationId"=$1 AND x.status='ISSUED') AS "invoiceCount",
              (SELECT count(*)::int FROM email_outbox o WHERE o."organizationId"=$1 AND o.template='SUBSCRIPTION_ACTIVATED') AS "activationEmailCount",
              (SELECT count(*)::int FROM email_outbox o WHERE o."organizationId"=$1 AND o.template='RENEWAL_SUCCEEDED') AS "renewalEmailCount"
              FROM billing_webhook_events e CROSS JOIN LATERAL (
                SELECT x.id,x."organizationId",x."documentStorageKey",x."documentSha256",x."subtotalMinor",x."taxMinor",x."totalMinor",x.status
                FROM billing_invoices x WHERE x."organizationId"=$1 AND x.status='ISSUED'
                ORDER BY x."issuedAt",x.id LIMIT 1
              ) i
              WHERE e."providerEventId"=$2 AND i."organizationId"=$1 AND i.status='ISSUED'`, [buyer.organizationId, eventId]);
            const rejectedWrongAccount = await audit.query(`SELECT 1 FROM billing_webhook_events WHERE "providerEventId"=$1`, [`evt_wrong_account_${buyer.planCode}-${buyer.interval}`.toLowerCase()]);
            if (rejectedWrongAccount.rowCount !== 0) throw new Error(`Wrong-account webhook was persisted for ${buyer.planCode}/${buyer.interval}`);
            const row = persisted.rows[0];
            const isRenewalJourney = buyer.planCode === "BASIC" && buyer.interval === "MONTH";
            if (persisted.rowCount !== 1 || row.eventStatus !== "PROCESSED" || row.paymentCount !== (isRenewalJourney ? 2 : 1) ||
              row.invoiceCount !== (isRenewalJourney ? 2 : 1) || row.activationEmailCount !== 1 || row.renewalEmailCount !== (isRenewalJourney ? 2 : 1) ||
              row.subtotalMinor !== expectedBase || row.taxMinor !== expectedTax || row.totalMinor !== expectedAmount) {
              throw new Error(`Local billing E2E persisted invariants failed for ${buyer.planCode}/${buyer.interval}: ${JSON.stringify(row ?? null)}`);
            }
            const storedPdf = await readFile(path.join(localBillingRuntimeEnv.BILLING_INVOICE_STORAGE_DIR, row.documentStorageKey));
            const downloadedPath = path.join(browserArtifactRoot, "local-billing-e2e", `${buyer.planCode.toLowerCase()}-${buyer.interval.toLowerCase()}-buyer-downloaded-invoice.pdf`);
            const downloadedPdf = await readFile(downloadedPath);
            const storedHash = createHash("sha256").update(storedPdf).digest("hex");
            const downloadedHash = createHash("sha256").update(downloadedPdf).digest("hex");
            if (storedHash !== row.documentSha256 || downloadedHash !== row.documentSha256) throw new Error(`Stored and downloaded invoice PDF hashes differ for ${buyer.planCode}/${buyer.interval}`);
            process.stdout.write(`LOCAL_BILLING_E2E_PERSISTED ${JSON.stringify({ plan: buyer.planCode, interval: buyer.interval, webhook: row.eventStatus, paymentCount: row.paymentCount, invoiceCount: row.invoiceCount, activationEmailCount: row.activationEmailCount, invoiceAmountMinor: row.totalMinor, documentHashMatched: true })}\n`);
          }
        } finally { await audit.end(); }
      }
      await restartApi(workerEnv);
    }
  } else {
    process.stderr.write(`Could not generate authenticated billing browser states: ${billingStates.stderr}\n`);
    results.push({ name: "authenticated-billing-state-setup", code: billingStates.code, passed: 0, failed: 1, skipped: 0 });
  }
  }

  // Exercise the current production bundle without changing the test frontend
  // server or any application configuration. The bundle is pointed only at
  // this run's disposable loopback API.
  if (!focusedPlanManagement && !focusedTestMode && !focusedBuyerBilling && !focusedLocalBilling && !focusedPriceApproval && viteChild && viteChild.exitCode === null && viteChild.signalCode === null) {
    viteChild.kill("SIGTERM");
    await new Promise((resolve) => { const timer = setTimeout(resolve, 5000); viteChild.once("exit", () => { clearTimeout(timer); resolve(); }); });
    viteChild = undefined;
  }
  if (!focusedPlanManagement && !focusedTestMode && !focusedBuyerBilling && !focusedLocalBilling && !focusedPriceApproval) await restartApi();
  if (!focusedPlanManagement && !focusedTestMode && !focusedBuyerBilling && !focusedLocalBilling && !focusedPriceApproval) process.stdout.write("\n=== Building isolated production frontend ===\n");
  const viteCli = path.join(frontendDirectory, "node_modules", "vite", "bin", "vite.js");
  const productionBuild = focusedPlanManagement || focusedTestMode || focusedBuyerBilling || focusedLocalBilling || focusedPriceApproval ? { code: 0, stdout: "", stderr: "" } : await run(process.execPath, [viteCli, "build", "--mode", "production"], {
    cwd: frontendDirectory,
    env: { ...environment, VITE_BASE_URL: apiUrl },
    capture: true,
  });
  process.stdout.write(productionBuild.stdout);
  if (productionBuild.stderr) process.stderr.write(productionBuild.stderr);
  if (focusedPlanManagement || focusedTestMode || focusedBuyerBilling || focusedLocalBilling || focusedPriceApproval) {
    // The focused browser spec ran above against the authenticated loopback Vite server.
  } else if (productionBuild.code !== 0) {
    results.push({ name: "isolated-production-build", code: productionBuild.code, passed: 0, failed: 1, skipped: 0 });
  } else {
    process.stdout.write("\n=== Phase 32 production-bundle browser verification ===\n");
    viteChild = launch(process.execPath, [viteCli, "preview", "--host", "127.0.0.1", "--port", String(webPort), "--strictPort"], {
      cwd: frontendDirectory,
      env: { ...playEnv, NODE_ENV: "production", VITE_BASE_URL: apiUrl },
      capture: true,
    });
    const previewTail = [];
    for (const stream of [viteChild.stdout, viteChild.stderr]) {
      stream.setEncoding("utf8").on("data", (chunk) => { previewTail.push(chunk); if (previewTail.length > 20) previewTail.shift(); });
    }
    await waitForFrontend(frontendUrl, viteChild);
    const result = await run(process.execPath, [
      playwright, "test",
      "e2e/phase14-authenticated-local.spec.js",
      "e2e/vendor-portal.spec.js",
      "--grep", "production bundle preserves authenticated Buyer session|secure generic login forms require tenant context",
      "--trace=retain-on-failure", "--reporter=list",
    ], {
      cwd: frontendDirectory,
      env: { ...playEnv, PLAYWRIGHT_EXPECT_PRODUCTION: "1", PLAYWRIGHT_NO_WEB_SERVER: "1" },
      capture: true,
    });
    process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    const summary = [...result.stdout.matchAll(/(\d+) passed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
    const failures = [...result.stdout.matchAll(/(\d+) failed(?:\s*\([^\n]+\))?/g)].at(-1)?.[1];
    const skips = [...result.stdout.matchAll(/(\d+) skipped/g)].at(-1)?.[1];
    results.push({ name: "production-bundle-browser", code: result.code, passed: Number(summary ?? 0), failed: Number(failures ?? 0), skipped: Number(skips ?? 0) });
    if (result.code !== 0) process.stderr.write(`Production preview diagnostics: ${previewTail.join("").slice(-2500)}\n`);
  }
  }
  if (focusedProductionBundle && !results.some((item) => item.name === "production-bundle-browser")) {
    throw new Error("The production-bundle selector completed without executing its guarded browser cases");
  }
  const totals = results.reduce((sum, item) => ({ passed: sum.passed + item.passed, failed: sum.failed + item.failed, skipped: sum.skipped + item.skipped }), { passed: 0, failed: 0, skipped: 0 });
  process.stdout.write(`\nPHASE31_PLAYWRIGHT_TOTALS ${JSON.stringify(totals)}\n`);
  exitCode = results.some((item) => item.code !== 0) ? 1 : 0;
  }
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : "Phase 31 browser harness failed"}\n`);
  exitCode = 1;
} finally {
  if (localFakeProvider) await localFakeProvider.close().catch((error) => { process.stderr.write(`Local fake provider cleanup failed: ${error.message}\\n`); exitCode = 1; });
  for (const child of [viteChild, workerChild, apiChild]) {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      await new Promise((resolve) => { const timer = setTimeout(resolve, 5000); child.once("exit", () => { clearTimeout(timer); resolve(); }); });
    }
  }
  if (pgStarted) await run(pgCtl, ["-D", dataDirectory, "-m", "fast", "-w", "-t", "30", "stop"]).then((result) => { if (result.code !== 0) exitCode = 1; });
  await rm(tempDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }).catch((error) => { process.stderr.write(`Disposable run cleanup failed: ${error.message}\n`); exitCode = 1; });
}
process.exitCode = exitCode;
