import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcrypt";
import pg from "pg";

const { Client } = pg;
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const fixturePath = path.resolve(process.env.BIDMI_PHASE14_FIXTURE_FILE ?? path.join(repoRoot, ".phase14-local", "phase14-test-accounts.json"));
const required = [
  "DATABASE_URL",
  "BIDMI_PHASE14_EXPECTED_DATABASE",
  "BIDMI_PHASE14_EXPECTED_USER",
  "BIDMI_PHASE14_EXPECTED_PORT",
  "BIDMI_PHASE14_EXPECTED_SYSTEM_ID",
  "BIDMI_PHASE14_INSTANCE_ID",
];
for (const key of required) if (!process.env[key]?.trim()) throw new Error(`${key} is required`);

const url = new URL(process.env.DATABASE_URL);
if (!new Set(["postgres:", "postgresql:"]).has(url.protocol)
  || url.hostname !== "127.0.0.1"
  || Number(url.port) !== Number(process.env.BIDMI_PHASE14_EXPECTED_PORT)
  || Number(url.port) < 10_000
  || url.pathname.slice(1) !== process.env.BIDMI_PHASE14_EXPECTED_DATABASE
  || decodeURIComponent(url.username) !== process.env.BIDMI_PHASE14_EXPECTED_USER
  || url.password) {
  throw new Error("Fixture target must be the explicitly identified passwordless loopback Phase 14 database");
}
if (!/^phase14-[a-f0-9-]{16,}$/i.test(process.env.BIDMI_PHASE14_INSTANCE_ID)) {
  throw new Error("Invalid Phase 14 disposable instance marker");
}

const client = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3000 });
await client.connect();
let tempPath;
async function ensureForeignOperation(manifest, instanceId) {
  if (manifest.foreignCheckoutOperationId) return;
  const defaultOrganization = await client.query(`SELECT id FROM organizations WHERE id='01900000-0000-7000-8000-000000000010' LIMIT 1`);
  if (!defaultOrganization.rowCount) throw new Error("Synthetic migration rehearsal organization is unavailable for cross-tenant fixture");
  const idempotencyKey = `phase14-fixture-${instanceId.slice(-12)}`;
  const prior = await client.query(`SELECT id FROM billing_provider_operations WHERE "organizationId"=$1 AND product='BIDMI_CORE' AND "operationType"='SUBSCRIPTION_CREATE' AND "idempotencyKey"=$2 LIMIT 1`, [defaultOrganization.rows[0].id, idempotencyKey]);
  manifest.foreignCheckoutOperationId = prior.rows[0]?.id ?? randomUUID();
  if (!prior.rowCount) {
    const now = new Date();
    await client.query(`
      INSERT INTO billing_provider_operations
        (id,"organizationId",product,"operationType","idempotencyKey","providerMode","requestFingerprint",state,"lastErrorCategory","reconciliationStatus","createdAt","updatedAt")
      VALUES ($1,$2,'BIDMI_CORE','SUBSCRIPTION_CREATE',$3,'DISABLED',$4,'FAILED','SYNTHETIC_NO_PROVIDER_WRITE','NOT_REQUIRED',$5,$5)
    `, [manifest.foreignCheckoutOperationId, defaultOrganization.rows[0].id, idempotencyKey, `phase14-no-provider-${instanceId}`, now]);
  }
  tempPath = `${fixturePath}.${process.pid}.pending`;
  await writeFile(tempPath, JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600 });
  const { rename } = await import("node:fs/promises");
  await rename(tempPath, fixturePath);
  tempPath = undefined;
}

async function ensurePhase15PlatformAdmin(manifest, instanceId) {
  if (manifest.platformAdminPhase15) {
    const account = manifest.platformAdminPhase15;
    const existing = await client.query(`
      SELECT id, role, "organizationId", "passwordHash", "mfaEnabled"
      FROM users WHERE email=$1 LIMIT 1
    `, [account.email]);
    if (existing.rowCount) {
      const user = existing.rows[0];
      if (user.role !== "PLATFORM_SUPER_ADMIN" || user.organizationId !== null) {
        throw new Error("Namespaced Phase 15 synthetic Platform account has an unexpected role or tenant; refusing to overwrite it");
      }
      const passwordMatches = await bcrypt.compare(account.password, user.passwordHash);
      const resetUntrackedMfa = !account.mfaSecret && user.mfaEnabled;
      if (passwordMatches && !resetUntrackedMfa) return;

      // The test runner owns this disposable, manifest-namespaced account.
      // Restore fixture credentials and clear MFA only when the manifest has
      // no matching secret. Browser groups may deliberately change both, so
      // reconcile state before later shard setup uses the manifest credentials.
      const passwordHash = passwordMatches ? user.passwordHash : await bcrypt.hash(account.password, 12);
      await client.query(`
        UPDATE users
        SET "passwordHash"=$2,
            "mfaEnabled"=CASE WHEN $3 THEN false ELSE "mfaEnabled" END,
            "mfaSecretEnc"=CASE WHEN $3 THEN NULL ELSE "mfaSecretEnc" END,
            "mfaBackupCodesHash"=CASE WHEN $3 THEN NULL ELSE "mfaBackupCodesHash" END,
            "mfaVerifiedAt"=CASE WHEN $3 THEN NULL ELSE "mfaVerifiedAt" END,
            "updatedAt"=$4
        WHERE id=$1
      `, [user.id, passwordHash, resetUntrackedMfa, new Date()]);
      const verified = await client.query(`SELECT "passwordHash", "mfaEnabled", "mfaSecretEnc" FROM users WHERE id=$1`, [user.id]);
      if (!verified.rowCount
        || !(await bcrypt.compare(account.password, verified.rows[0].passwordHash))
        || (resetUntrackedMfa && (verified.rows[0].mfaEnabled || verified.rows[0].mfaSecretEnc != null))) {
        throw new Error("Unable to restore the namespaced Phase 15 synthetic Platform account password");
      }
      return;
    }

    const passwordHash = await bcrypt.hash(account.password, 12);
    await client.query(`
      INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt")
      VALUES ($1,$2,$3,$4,'PLATFORM_SUPER_ADMIN'::"UserRole",'PROCUREMENT_STAFF'::"BuyerPermission",NULL,$5)
    `, [randomUUID(), account.email, "Phase 15 Synthetic Platform Admin", passwordHash, new Date()]);
    return;
  }
  const account = {
    email: `phase15-platform-${instanceId.slice(-12)}@example.invalid`,
    password: randomBytes(24).toString("base64url"),
    mfaSecret: null,
  };
  const existing = await client.query(`SELECT id FROM users WHERE email=$1 LIMIT 1`, [account.email]);
  if (existing.rowCount) throw new Error("Namespaced Phase 15 synthetic Platform account exists without its fixture manifest; refusing to overwrite it");
  const passwordHash = await bcrypt.hash(account.password, 12);
  await client.query("BEGIN");
  try {
    await client.query(`
      INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt")
      VALUES ($1,$2,$3,$4,'PLATFORM_SUPER_ADMIN'::"UserRole",'PROCUREMENT_STAFF'::"BuyerPermission",NULL,$5)
    `, [randomUUID(), account.email, "Phase 15 Synthetic Platform Admin", passwordHash, new Date()]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  manifest.platformAdminPhase15 = account;
  tempPath = `${fixturePath}.${process.pid}.pending`;
  await writeFile(tempPath, JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600 });
  const { rename } = await import("node:fs/promises");
  await rename(tempPath, fixturePath);
  tempPath = undefined;
}

async function ensurePhase15BuyerStaff(manifest, instanceId) {
  if (manifest.buyerStaff) return;
  const organization = await client.query(`SELECT id FROM organizations WHERE id=$1 LIMIT 1`, [manifest.organization.id]);
  if (!organization.rowCount) throw new Error("Synthetic Buyer organization does not match its fixture manifest");
  const account = {
    email: `phase15-buyer-staff-${instanceId.slice(-12)}@example.invalid`,
    password: randomBytes(24).toString("base64url"),
  };
  const existing = await client.query(`SELECT id FROM users WHERE email=$1 LIMIT 1`, [account.email]);
  if (existing.rowCount) throw new Error("Namespaced Phase 15 synthetic Buyer staff exists without its fixture manifest; refusing to overwrite it");
  const passwordHash = await bcrypt.hash(account.password, 12);
  await client.query(`
    INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt")
    VALUES ($1,$2,$3,$4,'BUYER'::"UserRole",'PROCUREMENT_STAFF'::"BuyerPermission",$5,$6)
  `, [randomUUID(), account.email, "Phase 15 Synthetic Buyer Staff", passwordHash, organization.rows[0].id, new Date()]);
  manifest.buyerStaff = account;
  tempPath = `${fixturePath}.${process.pid}.pending`;
  await writeFile(tempPath, JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600 });
  const { rename } = await import("node:fs/promises");
  await rename(tempPath, fixturePath);
  tempPath = undefined;
}

async function ensurePhase16BuyerViewer(manifest, instanceId) {
  if (manifest.buyerViewer) return;
  const organization = await client.query(`SELECT id FROM organizations WHERE id=$1 LIMIT 1`, [manifest.organization.id]);
  if (!organization.rowCount) throw new Error("Synthetic Buyer organization does not match its fixture manifest");
  const account = {
    email: `phase16-buyer-viewer-${instanceId.slice(-12)}@example.invalid`,
    password: randomBytes(24).toString("base64url"),
  };
  const existing = await client.query(`SELECT id FROM users WHERE email=$1 LIMIT 1`, [account.email]);
  if (existing.rowCount) throw new Error("Namespaced Phase 16 synthetic Buyer viewer exists without its fixture manifest; refusing to overwrite it");
  const passwordHash = await bcrypt.hash(account.password, 12);
  await client.query(`
    INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt")
    VALUES ($1,$2,$3,$4,'BUYER'::"UserRole",'VIEWER'::"BuyerPermission",$5,$6)
  `, [randomUUID(), account.email, "Phase 16 Synthetic Buyer Viewer", passwordHash, organization.rows[0].id, new Date()]);
  manifest.buyerViewer = account;
  tempPath = `${fixturePath}.${process.pid}.pending`;
  await writeFile(tempPath, JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600 });
  const { rename } = await import("node:fs/promises");
  await rename(tempPath, fixturePath);
  tempPath = undefined;
}

async function ensurePhase18BuyerApprover(manifest, instanceId) {
  if (manifest.phase18BuyerApprover) return;
  const organization = await client.query(`SELECT id FROM organizations WHERE id=$1 LIMIT 1`, [manifest.organization.id]);
  if (!organization.rowCount) throw new Error("Synthetic Buyer organization does not match its fixture manifest");
  const account = {
    email: `phase18-approver-${instanceId.slice(-12)}@example.invalid`,
    password: randomBytes(24).toString("base64url"),
  };
  const existing = await client.query(`SELECT id FROM users WHERE email=$1 LIMIT 1`, [account.email]);
  if (existing.rowCount) throw new Error("Namespaced Phase 18 synthetic Buyer approver exists without its fixture manifest; refusing to overwrite it");
  const passwordHash = await bcrypt.hash(account.password, 12);
  await client.query(`
    INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt")
    VALUES ($1,$2,$3,$4,'BUYER'::"UserRole",'PROCUREMENT_ADMIN'::"BuyerPermission",$5,$6)
  `, [randomUUID(), account.email, "Phase 18 Synthetic Buyer Approver", passwordHash, organization.rows[0].id, new Date()]);
  manifest.phase18BuyerApprover = account;
  tempPath = `${fixturePath}.${process.pid}.pending`;
  await writeFile(tempPath, JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600 });
  const { rename } = await import("node:fs/promises");
  await rename(tempPath, fixturePath);
  tempPath = undefined;
}

async function ensurePhase18ProcurementTenant(manifest, instanceId) {
  if (manifest.phase18Procurement) {
    await client.query(`UPDATE vendors SET "gstNumber"=$1 WHERE id=$2 AND "gstNumber" IS NULL`, ["27ABCDE1234F1Z5", manifest.phase18Procurement.vendor.id]);
    return;
  }
  const tag = instanceId.slice(-12);
  const slug = `phase18-procurement-${tag}`;
  const existingOrg = await client.query(`SELECT id FROM organizations WHERE name=$1 LIMIT 1`, ["BID MI Phase 18 Synthetic Procurement Organization"]);
  if (existingOrg.rowCount) throw new Error("Namespaced Phase 18 procurement tenant exists without its fixture manifest; refusing to overwrite it");
  const plan = await client.query(`SELECT id FROM plans WHERE code='ENTERPRISE' AND "isActive"=true LIMIT 1`);
  if (!plan.rowCount) throw new Error("No active ENTERPRISE plan exists; Phase 18 will not invent a plan or feature flags");
  const phase18 = {
    organization: { id: randomUUID(), name: "BID MI Phase 18 Synthetic Procurement Organization", slug },
    foreignOrganization: { id: randomUUID(), name: "BID MI Phase 18 Synthetic Foreign Organization", slug: `phase18-foreign-${tag}` },
    buyer: { email: `phase18-buyer-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
    vendor: { id: randomUUID(), email: `phase18-vendor-${tag}@example.invalid`, password: randomBytes(24).toString("base64url"), code: `phase18-${tag}-VEN` },
    otherVendor: { id: randomUUID(), email: `phase18-other-vendor-${tag}@example.invalid`, password: randomBytes(24).toString("base64url"), code: `phase18-${tag}-OTH` },
    buyerStaff: { email: `phase18-staff-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
    buyerApprover: { email: `phase18-approver-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
    foreignBuyer: { email: `phase18-foreign-buyer-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
  };
  const users = [
    { ...phase18.buyer, name: "Phase 18 Synthetic Buyer Admin", role: "BUYER", permission: "PROCUREMENT_ADMIN", orgId: phase18.organization.id },
    { ...phase18.vendor, name: "Phase 18 Synthetic Invited Vendor", role: "VENDOR", permission: "PROCUREMENT_STAFF", orgId: phase18.organization.id },
    { ...phase18.otherVendor, name: "Phase 18 Synthetic Noninvited Vendor", role: "VENDOR", permission: "PROCUREMENT_STAFF", orgId: phase18.organization.id },
    { ...phase18.buyerStaff, name: "Phase 18 Synthetic Buyer Staff", role: "BUYER", permission: "PROCUREMENT_STAFF", orgId: phase18.organization.id },
    { ...phase18.buyerApprover, name: "Phase 18 Synthetic Buyer Approver", role: "BUYER", permission: "PROCUREMENT_ADMIN", orgId: phase18.organization.id },
    { ...phase18.foreignBuyer, name: "Phase 18 Synthetic Foreign Buyer", role: "BUYER", permission: "PROCUREMENT_ADMIN", orgId: phase18.foreignOrganization.id },
  ];
  for (const user of users) user.passwordHash = await bcrypt.hash(user.password, 12);
  const now = new Date();
  await client.query("BEGIN");
  try {
    await client.query(`INSERT INTO organizations (id,name,"planId","companyName","updatedAt") VALUES ($1,$2,$3,$2,$4)`, [phase18.organization.id, phase18.organization.name, plan.rows[0].id, now]);
    await client.query(`INSERT INTO organizations (id,name,"planId","companyName","updatedAt") VALUES ($1,$2,$3,$2,$4)`, [phase18.foreignOrganization.id, phase18.foreignOrganization.name, plan.rows[0].id, now]);
    for (const user of users) {
      await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,$3,$4,$5::"UserRole",$6::"BuyerPermission",$7,$8)`, [randomUUID(), user.email, user.name, user.passwordHash, user.role, user.permission, user.orgId, now]);
    }
    for (const [vendor, gstNumber] of [[phase18.vendor, "27ABCDE1234F1Z5"], [phase18.otherVendor, "27ABCDE1234F2Z5"]]) {
      const user = await client.query(`SELECT id FROM users WHERE email=$1`, [vendor.email]);
      await client.query(`INSERT INTO vendors (id,"vendorCode","organizationId","tradingName","primaryEmail","gstNumber",status,"isIravyaProcurementOnly","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',false,$7)`, [vendor.id, vendor.code, phase18.organization.id, vendor.email.startsWith("phase18-other") ? "Phase 18 Synthetic Noninvited Vendor Ltd" : "Phase 18 Synthetic Invited Vendor Ltd", vendor.email, gstNumber, now]);
      await client.query(`INSERT INTO vendor_members (id,"vendorId","userId","isAdmin") VALUES ($1,$2,$3,true)`, [randomUUID(), vendor.id, user.rows[0].id]);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
  manifest.phase18Procurement = phase18;
  tempPath = `${fixturePath}.${process.pid}.pending`;
  await writeFile(tempPath, JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600 });
  const { rename } = await import("node:fs/promises");
  await rename(tempPath, fixturePath);
  tempPath = undefined;
}

async function ensurePhase19ProcurementRuns(manifest, instanceId) {
  manifest.phase19ProcurementRuns ??= [];
  const plan = await client.query(`SELECT id FROM plans WHERE code='ENTERPRISE' AND "isActive"=true LIMIT 1`);
  if (!plan.rowCount) throw new Error("No active ENTERPRISE plan exists; Phase 19 will not invent a plan or feature flags");

  for (let index = 0; index < 3; index += 1) {
    if (manifest.phase19ProcurementRuns[index]) continue;
    const tag = `${instanceId.slice(-8)}-r${index + 1}`;
    const fixture = {
      organization: { id: randomUUID(), name: `BID MI Phase 19 Synthetic Procurement ${index + 1}`, slug: `phase19-procurement-${tag}` },
      foreignOrganization: { id: randomUUID(), name: `BID MI Phase 19 Synthetic Foreign ${index + 1}`, slug: `phase19-foreign-${tag}` },
      buyer: { email: `phase19-buyer-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
      vendor: { id: randomUUID(), email: `phase19-vendor-${tag}@example.invalid`, password: randomBytes(24).toString("base64url"), code: `p19-${tag}-VEN` },
      otherVendor: { id: randomUUID(), email: `phase19-other-vendor-${tag}@example.invalid`, password: randomBytes(24).toString("base64url"), code: `p19-${tag}-OTH` },
      buyerStaff: { email: `phase19-staff-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
      buyerApprover: { email: `phase19-approver-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
      foreignBuyer: { email: `phase19-foreign-buyer-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
    };
    const users = [
      { account: fixture.buyer, name: "Phase 19 Synthetic Buyer Admin", role: "BUYER", permission: "PROCUREMENT_ADMIN", organizationId: fixture.organization.id },
      { account: fixture.vendor, name: "Phase 19 Synthetic Invited Vendor", role: "VENDOR", permission: "PROCUREMENT_STAFF", organizationId: fixture.organization.id },
      { account: fixture.otherVendor, name: "Phase 19 Synthetic Noninvited Vendor", role: "VENDOR", permission: "PROCUREMENT_STAFF", organizationId: fixture.organization.id },
      { account: fixture.buyerStaff, name: "Phase 19 Synthetic Buyer Staff", role: "BUYER", permission: "PROCUREMENT_STAFF", organizationId: fixture.organization.id },
      { account: fixture.buyerApprover, name: "Phase 19 Synthetic Buyer Approver", role: "BUYER", permission: "PROCUREMENT_ADMIN", organizationId: fixture.organization.id },
      { account: fixture.foreignBuyer, name: "Phase 19 Synthetic Foreign Buyer", role: "BUYER", permission: "PROCUREMENT_ADMIN", organizationId: fixture.foreignOrganization.id },
    ];
    for (const user of users) user.passwordHash = await bcrypt.hash(user.account.password, 12);
    const existing = await client.query(`SELECT id FROM organizations WHERE id IN ($1,$2)`, [fixture.organization.id, fixture.foreignOrganization.id]);
    if (existing.rowCount) throw new Error("Phase 19 synthetic tenant exists without its fixture manifest; refusing to overwrite it");

    const now = new Date();
    await client.query("BEGIN");
    try {
      for (const organization of [fixture.organization, fixture.foreignOrganization]) {
        await client.query(`INSERT INTO organizations (id,name,"planId","companyName","updatedAt") VALUES ($1,$2,$3,$2,$4)`, [organization.id, organization.name, plan.rows[0].id, now]);
      }
      const userIds = new Map();
      for (const user of users) {
        const id = randomUUID();
        userIds.set(user.account.email, id);
        await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,$3,$4,$5::"UserRole",$6::"BuyerPermission",$7,$8)`, [id, user.account.email, user.name, user.passwordHash, user.role, user.permission, user.organizationId, now]);
      }
      for (const [vendor, name, gstNumber] of [[fixture.vendor, "Phase 19 Synthetic Invited Vendor Ltd", "27ABCDE1234F1Z5"], [fixture.otherVendor, "Phase 19 Synthetic Noninvited Vendor Ltd", "27ABCDE1234F1Z6"]]) {
        await client.query(`INSERT INTO vendors (id,"vendorCode","organizationId","tradingName","primaryEmail","gstNumber",status,"isIravyaProcurementOnly","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',false,$7)`, [vendor.id, vendor.code, fixture.organization.id, name, vendor.email, gstNumber, now]);
        await client.query(`INSERT INTO vendor_members (id,"vendorId","userId","isAdmin") VALUES ($1,$2,$3,true)`, [randomUUID(), vendor.id, userIds.get(vendor.email)]);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
    manifest.phase19ProcurementRuns[index] = fixture;
    tempPath = `${fixturePath}.${process.pid}.pending`;
    await writeFile(tempPath, JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600 });
    const { rename } = await import("node:fs/promises");
    await rename(tempPath, fixturePath);
    tempPath = undefined;
  }
}

try {
  const { rows: [identity] } = await client.query(`
    SELECT current_database() AS database_name, current_user AS database_user,
      regexp_replace(inet_server_addr()::text, '/(32|128)$', '') AS server_address,
      inet_server_port() AS server_port,
      (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier,
      current_setting('bidmi.test_instance', true) AS instance_id
  `);
  if (identity.database_name !== process.env.BIDMI_PHASE14_EXPECTED_DATABASE
    || identity.database_user !== process.env.BIDMI_PHASE14_EXPECTED_USER
    || identity.server_address !== "127.0.0.1"
    || Number(identity.server_port) !== Number(process.env.BIDMI_PHASE14_EXPECTED_PORT)
    || identity.system_identifier !== process.env.BIDMI_PHASE14_EXPECTED_SYSTEM_ID
    || identity.instance_id !== process.env.BIDMI_PHASE14_INSTANCE_ID) {
    throw new Error("Live PostgreSQL identity did not match the disposable Phase 14 allowlist");
  }

  try {
    const existing = JSON.parse(await readFile(fixturePath, "utf8"));
    if (existing.instanceId !== identity.instance_id || existing.database !== identity.database_name) {
      throw new Error("Existing fixture manifest belongs to another database; refusing to replace it");
    }
    await ensurePhase15PlatformAdmin(existing, identity.instance_id);
    await ensurePhase15BuyerStaff(existing, identity.instance_id);
    await ensurePhase16BuyerViewer(existing, identity.instance_id);
    await ensurePhase18BuyerApprover(existing, identity.instance_id);
    await ensurePhase18ProcurementTenant(existing, identity.instance_id);
    await ensurePhase19ProcurementRuns(existing, identity.instance_id);
    await ensureForeignOperation(existing, identity.instance_id);
    console.log(`Reusing synthetic Phase 14 fixtures from ${fixturePath}`);
    process.exitCode = 0;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const tag = identity.instance_id.slice(-12);
    const slug = `iravya-supplier-phase14-${tag}`;
    const prefix = `phase14-${tag}`;
    const plan = await client.query(`SELECT id FROM plans WHERE code='BUSINESS' AND "isActive"=true LIMIT 1`);
    if (!plan.rowCount) throw new Error("No active BUSINESS plan exists; fixtures will not invent or create a plan");
    const existingOrg = await client.query(`SELECT id FROM organizations WHERE name=$1 LIMIT 1`, ["BID MI Phase 14 Synthetic Organization"]);
    if (existingOrg.rowCount) throw new Error("Namespaced synthetic organization exists but the fixture manifest is missing; refusing to overwrite or rotate accounts");

    const credentials = {
      fixtureId: randomUUID(),
      instanceId: identity.instance_id,
      database: identity.database_name,
      planCode: "BUSINESS",
      organization: { id: randomUUID(), name: "BID MI Phase 14 Synthetic Organization", slug },
      iravyaVendorOrganization: { id: randomUUID(), name: "BID MI Phase 14 Synthetic Iravya Vendor Tenant", slug: `${slug}-iravya-vendor` },
      buyer: { email: `${prefix}-buyer@example.invalid`, password: randomBytes(24).toString("base64url") },
      vendor: { email: `${prefix}-vendor@example.invalid`, password: randomBytes(24).toString("base64url") },
      iravyaVendor: { email: `${prefix}-iravya-vendor@example.invalid`, password: randomBytes(24).toString("base64url") },
      platformAdmin: { email: `${prefix}-platform@example.invalid`, password: randomBytes(24).toString("base64url"), mfaSecret: null },
      platformAdminPhase15: { email: `phase15-platform-${tag}@example.invalid`, password: randomBytes(24).toString("base64url"), mfaSecret: null },
      buyerStaff: { email: `phase15-buyer-staff-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
      createdAt: new Date().toISOString(),
    };
    const users = [
      { ...credentials.buyer, name: "Phase 14 Synthetic Buyer Admin", role: "BUYER", buyerPermission: "PROCUREMENT_ADMIN", orgId: credentials.organization.id },
      { ...credentials.vendor, name: "Phase 14 Synthetic Vendor", role: "VENDOR", buyerPermission: "PROCUREMENT_STAFF", orgId: credentials.organization.id },
      { ...credentials.iravyaVendor, name: "Phase 14 Synthetic Iravya Vendor", role: "VENDOR", buyerPermission: "PROCUREMENT_STAFF", orgId: credentials.iravyaVendorOrganization.id },
      { ...credentials.platformAdmin, name: "Phase 14 Synthetic Platform Admin", role: "PLATFORM_SUPER_ADMIN", buyerPermission: "PROCUREMENT_STAFF", orgId: null },
      { ...credentials.platformAdminPhase15, name: "Phase 15 Synthetic Platform Admin", role: "PLATFORM_SUPER_ADMIN", buyerPermission: "PROCUREMENT_STAFF", orgId: null },
      { ...credentials.buyerStaff, name: "Phase 15 Synthetic Buyer Staff", role: "BUYER", buyerPermission: "PROCUREMENT_STAFF", orgId: credentials.organization.id },
    ];
    for (const user of users) user.passwordHash = await bcrypt.hash(user.password, 12);
    tempPath = `${fixturePath}.${process.pid}.pending`;
    await mkdir(path.dirname(fixturePath), { recursive: true });
    await writeFile(tempPath, JSON.stringify(credentials, null, 2), { flag: "wx", mode: 0o600 });

    await client.query("BEGIN");
    try {
      const now = new Date();
      await client.query(`INSERT INTO organizations (id,name,"planId","companyName","updatedAt") VALUES ($1,$2,$3,$2,$4)`, [credentials.organization.id, credentials.organization.name, plan.rows[0].id, now]);
      if (process.env.BIDMI_PHASE31_ONLY_GROUP === "buyer-team-lifecycle") {
        await client.query(`UPDATE organizations SET "customMaxEmployees"=20 WHERE id=$1`, [credentials.organization.id]);
      }
      await client.query(`INSERT INTO organizations (id,name,"planId","companyName","isIravyaVendorTenant","updatedAt") VALUES ($1,$2,$3,$2,true,$4)`, [credentials.iravyaVendorOrganization.id, credentials.iravyaVendorOrganization.name, plan.rows[0].id, now]);
      for (const user of users) {
        await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,$3,$4,$5::"UserRole",$6::"BuyerPermission",$7,$8)`, [randomUUID(), user.email, user.name, user.passwordHash, user.role, user.buyerPermission, user.orgId, now]);
      }
      const vendors = [
        { user: credentials.vendor, name: "Phase 14 Synthetic Vendor Ltd", code: `${prefix}-VEN`, iravyaOnly: false },
        { user: credentials.iravyaVendor, name: "Phase 14 Synthetic Iravya Supplier Ltd", code: `${prefix}-IRV`, organizationId: credentials.iravyaVendorOrganization.id, iravyaOnly: true },
      ];
      for (const vendor of vendors) {
        const vendorId = randomUUID();
        const vendorUser = await client.query(`SELECT id FROM users WHERE email=$1`, [vendor.user.email]);
        await client.query(`INSERT INTO vendors (id,"vendorCode","organizationId","tradingName","primaryEmail",status,"isIravyaProcurementOnly","updatedAt") VALUES ($1,$2,$3,$4,$5,'ACTIVE',$6,$7)`, [vendorId, vendor.code, vendor.organizationId ?? credentials.organization.id, vendor.name, vendor.user.email, vendor.iravyaOnly, now]);
        await client.query(`INSERT INTO vendor_members (id,"vendorId","userId","isAdmin") VALUES ($1,$2,$3,true)`, [randomUUID(), vendorId, vendorUser.rows[0].id]);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }
    const { rename } = await import("node:fs/promises");
    await rename(tempPath, fixturePath);
    tempPath = undefined;
    await ensureForeignOperation(credentials, identity.instance_id);
    await ensurePhase15PlatformAdmin(credentials, identity.instance_id);
    await ensurePhase15BuyerStaff(credentials, identity.instance_id);
    await ensurePhase16BuyerViewer(credentials, identity.instance_id);
    await ensurePhase18BuyerApprover(credentials, identity.instance_id);
    await ensurePhase18ProcurementTenant(credentials, identity.instance_id);
    await ensurePhase19ProcurementRuns(credentials, identity.instance_id);
    console.log(`Created Buyer, Vendor, Iravya Vendor, and Platform Admin synthetic accounts for the verified ${identity.database_name} database.`);
    console.log(`Credentials are stored locally at ${fixturePath}; keep this file private and do not commit or share it.`);
  }
} finally {
  if (tempPath) {
    const { unlink } = await import("node:fs/promises");
    await unlink(tempPath).catch(() => {});
  }
  await client.end();
}
