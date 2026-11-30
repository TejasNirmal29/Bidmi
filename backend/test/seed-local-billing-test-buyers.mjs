import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcrypt";
import pg from "pg";

const { Client } = pg;
const fixturePath = path.resolve(process.env.BIDMI_PHASE14_FIXTURE_FILE ?? "");
const buyerFile = path.resolve(process.env.LOCAL_BILLING_E2E_BUYERS_FILE ?? "");
const required = ["DATABASE_URL", "BIDMI_TEST_EXPECTED_DATABASE", "BIDMI_TEST_EXPECTED_USER", "BIDMI_TEST_EXPECTED_PORT", "BIDMI_TEST_EXPECTED_SYSTEM_ID", "BIDMI_TEST_INSTANCE_ID"];
for (const key of required) if (!process.env[key]?.trim()) throw new Error(`${key} is required`);
if (!process.env.DATABASE_URL?.startsWith("postgresql://") || !fixturePath || !buyerFile) throw new Error("Passwordless loopback database and private fixture paths are required");
const databaseUrl = new URL(process.env.DATABASE_URL);
if (databaseUrl.hostname !== "127.0.0.1" || databaseUrl.password || databaseUrl.pathname.slice(1) !== process.env.BIDMI_TEST_EXPECTED_DATABASE || decodeURIComponent(databaseUrl.username) !== process.env.BIDMI_TEST_EXPECTED_USER || databaseUrl.port !== process.env.BIDMI_TEST_EXPECTED_PORT || !databaseUrl.pathname.slice(1).startsWith("bidmi_test_")) throw new Error("Refusing non-isolated local billing fixture target");
const client = new Client({ connectionString: databaseUrl.toString(), connectionTimeoutMillis: 3000, application_name: "bidmi-local-billing-fixtures" });
await client.connect();
try {
  const { rows: [identity] } = await client.query(`SELECT current_database() AS db,current_user AS role,regexp_replace(inet_server_addr()::text,'/(32|128)$','') AS host,inet_server_port() AS port,(SELECT system_identifier::text FROM pg_control_system()) AS system_id,current_setting('bidmi.test_instance',true) AS marker`);
  if (identity.db !== process.env.BIDMI_TEST_EXPECTED_DATABASE || identity.role !== process.env.BIDMI_TEST_EXPECTED_USER || identity.host !== "127.0.0.1" || Number(identity.port) !== Number(process.env.BIDMI_TEST_EXPECTED_PORT) || identity.system_id !== process.env.BIDMI_TEST_EXPECTED_SYSTEM_ID || identity.marker !== process.env.BIDMI_TEST_INSTANCE_ID || !/^phase14-[a-f0-9-]{16,}$/i.test(identity.marker)) throw new Error("Local billing fixture database identity did not match its synthetic runtime marker");
  const accounts = JSON.parse(await readFile(fixturePath, "utf8"));
  if (accounts.database !== identity.db || accounts.instanceId !== identity.marker || !accounts.organization?.id || !accounts.buyer?.email) throw new Error("Synthetic Phase 14 account fixture does not match this local test database");
  try {
    const existing = JSON.parse(await readFile(buyerFile, "utf8"));
    if (existing.database !== identity.db || existing.instanceId !== identity.marker || existing.buyers?.length !== 6) throw new Error("Existing local billing buyer manifest does not match the verified database; refusing to replace it");
    console.log("Reusing six local synthetic billing buyers and lifecycle fixture.");
    process.exitCode = 0;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const plans = [
      { planCode: "BASIC", interval: "MONTH", amountMinor: 1180000, baseMinor: 1000000, taxMinor: 180000, razorpayPlanId: "plan_Tvc4oiPXLmRGAv" },
      { planCode: "BASIC", interval: "YEAR", amountMinor: 14160000, baseMinor: 12000000, taxMinor: 2160000, razorpayPlanId: "plan_Tvc75n4yVR7qjF" },
      { planCode: "BUSINESS", interval: "MONTH", amountMinor: 2360000, baseMinor: 2000000, taxMinor: 360000, razorpayPlanId: "plan_Tvc97TN170jln4" },
      { planCode: "BUSINESS", interval: "YEAR", amountMinor: 28320000, baseMinor: 24000000, taxMinor: 4320000, razorpayPlanId: "plan_TvcBEI2cTJOFAs" },
      { planCode: "ENTERPRISE", interval: "MONTH", amountMinor: 3540000, baseMinor: 3000000, taxMinor: 540000, razorpayPlanId: "plan_TvcE02k1frJswL" },
      { planCode: "ENTERPRISE", interval: "YEAR", amountMinor: 42480000, baseMinor: 36000000, taxMinor: 6480000, razorpayPlanId: "plan_TvcGQZNV9Ss9Nc" },
    ];
    const organizations = new Map();
    const buyers = [];
    const existingBuyer = await client.query(`SELECT o.id AS "organizationId",o.slug,o."planId" FROM organizations o JOIN users u ON u."organizationId"=o.id WHERE u.email=$1 AND o.id=$2`, [accounts.buyer.email, accounts.organization.id]);
    if (!existingBuyer.rowCount) throw new Error("Synthetic Buyer organization does not match its fixture identity");
    organizations.set("BASIC:MONTH", existingBuyer.rows[0]);
    const onboarding = await client.query(`SELECT id FROM plans WHERE code='ONBOARDING_PENDING' AND "isInternal"=true LIMIT 1`);
    if (!onboarding.rowCount) throw new Error("Internal onboarding plan is unavailable");
    await client.query("BEGIN");
    try {
      for (const price of plans) {
        let org = organizations.get(`${price.planCode}:${price.interval}`);
        let account;
        if (!org) {
          const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
          const code = `${price.planCode.toLowerCase()}-${price.interval.toLowerCase()}`;
          const slug = `local-billing-${code}-${suffix}`;
          const email = `local-${code}-${suffix}@example.invalid`;
          account = { email, password: randomBytes(32).toString("base64url") };
          const organizationId = randomUUID();
          await client.query(`INSERT INTO organizations (id,name,slug,"planId","companyName","companyAddress","companyCity","companyState","companyPincode","companyGstNumber","billingEmail","billingEnforced","updatedAt") VALUES ($1,$2,$3,$4,$2,'1 Local Test Street','Bengaluru','Karnataka','560001','29ABCDE1234F1Z5',$5,true,now())`, [organizationId, `Local synthetic ${price.planCode} ${price.interval} Buyer`, slug, onboarding.rows[0].id, email]);
          await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,$3,$4,'BUYER'::"UserRole",'PROCUREMENT_ADMIN'::"BuyerPermission",$5,now())`, [randomUUID(), email, `Local ${price.planCode} Billing Buyer`, await bcrypt.hash(account.password, 12), organizationId]);
          org = { organizationId, slug, planId: onboarding.rows[0].id };
        } else {
          account = accounts.buyer;
          await client.query(`UPDATE organizations SET "billingEnforced"=true,"companyName"='Local Synthetic BID MI Buyer Ltd',"companyAddress"='1 Local Test Street',"companyCity"='Bengaluru',"companyState"='Karnataka',"companyPincode"='560001',"companyGstNumber"='29ABCDE1234F1Z5',"billingEmail"=$2,"updatedAt"=now() WHERE id=$1`, [org.organizationId, account.email]);
        }
        await client.query(`INSERT INTO billing_customers (id,"organizationId","contactEmail","createdAt","updatedAt") VALUES ($1,$2,$3,now(),now()) ON CONFLICT ("organizationId") DO UPDATE SET "contactEmail"=EXCLUDED."contactEmail","updatedAt"=now()`, [randomUUID(), org.organizationId, account.email]);
        await client.query(`DELETE FROM billing_tax_jurisdiction_policies WHERE "organizationId"=$1`, [org.organizationId]);
        await client.query(`INSERT INTO billing_tax_jurisdiction_policies (id,"organizationId","approvalRef",classification,"placeOfSupplyCode",treatment,"isApproved","effectiveFrom","createdAt","updatedAt") VALUES ($1,$2,$3,'SYNTHETIC_SERVICE','29','CGST_SGST',true,now(),now(),now())`, [randomUUID(), org.organizationId, `LOCAL-E2E-TAX-${org.organizationId}`]);
        buyers.push({ ...price, organizationId: org.organizationId, slug: org.slug, account });
      }
      const lifecycleSuffix = randomUUID().replaceAll("-", "").slice(0, 12);
      const lifecycleSlug = `local-billing-lifecycle-${lifecycleSuffix}`;
      const lifecycleEmail = `local-lifecycle-${lifecycleSuffix}@example.invalid`;
      const lifecycleAccount = { email: lifecycleEmail, password: randomBytes(32).toString("base64url") };
      const lifecycleOrg = randomUUID();
      await client.query(`INSERT INTO organizations (id,name,slug,"planId","companyName","billingEnforced","billingEmail","updatedAt") VALUES ($1,'Local Synthetic Lifecycle Buyer',$2,$3,'Local Synthetic Lifecycle Buyer Ltd',true,$4,now())`, [lifecycleOrg, lifecycleSlug, onboarding.rows[0].id, lifecycleEmail]);
      await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,'Local Synthetic Lifecycle Buyer',$3,'BUYER'::"UserRole",'PROCUREMENT_ADMIN'::"BuyerPermission",$4,now())`, [randomUUID(), lifecycleEmail, await bcrypt.hash(lifecycleAccount.password, 12), lifecycleOrg]);
      await client.query(`INSERT INTO billing_customers (id,"organizationId","contactEmail","createdAt","updatedAt") VALUES ($1,$2,$3,now(),now())`, [randomUUID(), lifecycleOrg, lifecycleEmail]);
      await client.query(`DELETE FROM billing_tax_jurisdiction_policies WHERE "organizationId"=$1`, [lifecycleOrg]);
      await client.query(`INSERT INTO billing_tax_jurisdiction_policies (id,"organizationId","approvalRef",classification,"placeOfSupplyCode",treatment,"isApproved","effectiveFrom","createdAt","updatedAt") VALUES ($1,$2,$3,'SYNTHETIC_SERVICE','29','CGST_SGST',true,now(),now(),now())`, [randomUUID(), lifecycleOrg, `LOCAL-E2E-TAX-${lifecycleOrg}`]);
      await client.query("COMMIT");
      const manifest = { syntheticOnly: true, database: identity.db, instanceId: identity.marker, buyers, lifecycle: { organizationId: lifecycleOrg, slug: lifecycleSlug, account: lifecycleAccount }, createdAt: new Date().toISOString() };
      await mkdir(path.dirname(buyerFile), { recursive: true });
      const pending = `${buyerFile}.${process.pid}.pending`;
      await writeFile(pending, JSON.stringify(manifest, null, 2), { flag: "wx", mode: 0o600 });
      await rename(pending, buyerFile);
      console.log("Created six local synthetic billing buyers plus a separate failed-payment lifecycle buyer.");
    } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; }
  }
} finally { await client.end(); }
