import { randomBytes, randomUUID } from "node:crypto";
import { readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcrypt";
import pg from "pg";
import dotenv from "dotenv";

const { Client } = pg;
const repoRoot = path.resolve(process.cwd(), "..");
const devMode = process.env.BIDMI_DEMO_SEED_TARGET === "BIDMI_DEV";
const devIdentity = { database: "bidmi_dev", role: "postgres", port: 5432, systemId: "7604123028049845320" };
const devEnv = devMode ? dotenv.parse(await readFile(path.join(repoRoot, "backend", ".env.development"))) : null;
const databaseUrl = devMode ? devEnv.DATABASE_URL : process.env.DATABASE_URL;
const fixturePath = path.resolve(devMode
  ? path.join(repoRoot, ".phase14-local", "iravya-dev-demo-accounts.json")
  : (process.env.BIDMI_PHASE14_FIXTURE_FILE ?? path.join(repoRoot, ".phase14-local", "phase14-test-accounts.json")));
let expected;

if (devMode) {
  const url = new URL(databaseUrl);
  if (!new Set(["postgres:", "postgresql:"]).has(url.protocol)
    || !new Set(["localhost", "127.0.0.1", "::1"]).has(url.hostname)
    || Number(url.port || 5432) !== devIdentity.port
    || url.pathname.slice(1) !== devIdentity.database
    || decodeURIComponent(url.username) !== devIdentity.role) {
    throw new Error("Dev demo seeding is allowlisted only for bidmi_dev on the verified local PostgreSQL target");
  }
  expected = { ...devIdentity, instanceId: null };
} else {
  const required = ["DATABASE_URL", "BIDMI_PHASE14_EXPECTED_DATABASE", "BIDMI_PHASE14_EXPECTED_USER", "BIDMI_PHASE14_EXPECTED_PORT", "BIDMI_PHASE14_EXPECTED_SYSTEM_ID", "BIDMI_PHASE14_INSTANCE_ID"];
  for (const key of required) if (!process.env[key]?.trim()) throw new Error(`${key} is required`);
  const url = new URL(databaseUrl);
  if (!new Set(["postgres:", "postgresql:"]).has(url.protocol)
    || url.hostname !== "127.0.0.1"
    || Number(url.port) !== Number(process.env.BIDMI_PHASE14_EXPECTED_PORT)
    || Number(url.port) < 10_000
    || url.pathname.slice(1) !== process.env.BIDMI_PHASE14_EXPECTED_DATABASE
    || decodeURIComponent(url.username) !== process.env.BIDMI_PHASE14_EXPECTED_USER
    || url.password) {
    throw new Error("Demo seeder target must be the explicitly identified passwordless Phase 14 loopback database");
  }
  if (!/^phase14-[a-f0-9-]{16,}$/i.test(process.env.BIDMI_PHASE14_INSTANCE_ID)) throw new Error("Invalid Phase 14 disposable instance marker");
  expected = {
    database: process.env.BIDMI_PHASE14_EXPECTED_DATABASE,
    role: process.env.BIDMI_PHASE14_EXPECTED_USER,
    port: Number(process.env.BIDMI_PHASE14_EXPECTED_PORT),
    systemId: process.env.BIDMI_PHASE14_EXPECTED_SYSTEM_ID,
    instanceId: process.env.BIDMI_PHASE14_INSTANCE_ID,
  };
}

let fixture;
try {
  fixture = JSON.parse(await readFile(fixturePath, "utf8"));
} catch (error) {
  if (error.code !== "ENOENT" || !devMode) throw error;
  fixture = { database: expected.database, systemId: expected.systemId };
}
if (fixture.database !== expected.database
  || (devMode && fixture.systemId && fixture.systemId !== expected.systemId)
  || (!devMode && fixture.instanceId !== expected.instanceId)) {
  throw new Error("Demo account manifest belongs to another database; refusing to seed");
}

const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 3000 });
await client.connect();
let pendingManifestPath;
try {
  // Prisma reads PostgreSQL timestamp-without-time-zone columns as UTC. Pin
  // this seed session to UTC so synthetic startsAt/createdAt values stay
  // consistent on hosts whose PostgreSQL cluster defaults to local time.
  await client.query("SET TIME ZONE 'UTC'");
  const { rows: [identity] } = await client.query(`
    SELECT current_database() AS database_name, current_user AS database_user,
      regexp_replace(inet_server_addr()::text, '/(32|128)$', '') AS server_address,
      inet_server_port() AS server_port,
      (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier,
      current_setting('bidmi.test_instance', true) AS instance_id
  `);
  const loopbackAddress = new Set(["127.0.0.1", "::1"]).has(identity.server_address);
  if (identity.database_name !== expected.database
    || identity.database_user !== expected.role
    || !loopbackAddress
    || Number(identity.server_port) !== expected.port
    || identity.system_identifier !== expected.systemId
    || identity.instance_id !== expected.instanceId) {
    throw new Error("Connected PostgreSQL identity does not match the explicit database allowlist");
  }

  if (devMode) {
    const requiredMigrations = ["20261031120000_iravya_item_vendor_po_link", "20261031130000_iravya_customer_price_gst_flag", "20261031140000_allow_vendor_link_without_private_po_cost", "20261102120000_iravya_tier_price_tax_configuration"];
    const migrations = await client.query(`SELECT migration_name FROM "_prisma_migrations" WHERE migration_name = ANY($1::text[]) AND finished_at IS NOT NULL AND rolled_back_at IS NULL`, [requiredMigrations]);
    if (migrations.rowCount !== requiredMigrations.length) throw new Error("Dev database is missing required schema migrations; demo seeding refuses to run migrations or alter the schema");
  }

  const showcaseProfile = !devMode && process.env.BIDMI_DEMO_SEED_PROFILE === "showcase";
  const demoKey = devMode ? "iravyaDemo" : showcaseProfile ? "phase14IravyaDemoV2" : "phase14IravyaDemo";
  if (fixture[demoKey]) {
    const prior = await client.query(`SELECT id FROM iravya_service_requests WHERE id=$1 AND "organizationId"=$2`, [fixture[demoKey].requestId, fixture[demoKey].organizationId]);
    if (!prior.rowCount) throw new Error("Demo manifest exists but its request is missing; refusing to recreate or overwrite demo records");
    console.log(`Iravya Procurement demo data is already present in verified ${devMode ? "bidmi_dev" : "Phase 14 disposable"} database.`);
  } else {
    const tag = devMode ? `dev-${identity.system_identifier.slice(-6)}` : identity.instance_id.slice(-10);
    const businessPlan = await client.query(`SELECT id FROM plans WHERE code='BUSINESS' AND "isActive"=true LIMIT 1`);
    if (!businessPlan.rowCount) throw new Error("No active BUSINESS plan exists; demo seeder will not invent a plan");

    const demo = {
      organizationId: randomUUID(),
      organizationSlug: `northstar-demo-procurement-${tag}`,
      vendorOrganizationId: randomUUID(),
      vendorOrganizationSlug: `aster-demo-iravya-vendor-${tag}`,
      buyer: { id: randomUUID(), email: `${devMode ? "dev-tejas-buyer" : "phase14-tejas-buyer"}-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
      buyerStaff: { id: randomUUID(), email: `${devMode ? "dev-tejas-staff" : "phase14-tejas-staff"}-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
      approver: { id: randomUUID(), email: `${devMode ? "dev-tejas-approver" : "phase14-tejas-approver"}-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
      taxApprover: { id: randomUUID(), email: `${devMode ? "dev-phase51-tax-approver" : "phase51-tax-approver"}-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
      vendorUser: { id: randomUUID(), email: `${devMode ? "dev-tejas-vendor" : "phase14-tejas-vendor"}-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
      vendorId: randomUUID(),
      requestId: randomUUID(),
      pricingRequestId: randomUUID(),
      draftRequestId: randomUUID(),
      mixedRequestId: randomUUID(),
      taxRules: [
        { id: randomUUID(), code: `P51-TEST-5-${tag.slice(-4)}`, classification: "SYNTHETIC-TEST-5", label: "Synthetic test-only 5%", gstPercent: "5.00", isExempt: false },
        { id: randomUUID(), code: `P51-TEST-12-${tag.slice(-4)}`, classification: "SYNTHETIC-TEST-12", label: "Synthetic test-only 12%", gstPercent: "12.00", isExempt: false },
        { id: randomUUID(), code: `P51-TEST-18-${tag.slice(-4)}`, classification: "SYNTHETIC-TEST-18", label: "Synthetic test-only 18%", gstPercent: "18.00", isExempt: false },
        { id: randomUUID(), code: `P51-TEST-EXEMPT-${tag.slice(-4)}`, classification: "SYNTHETIC-TEST-EXEMPT", label: "Synthetic test-only exemption", gstPercent: "0.00", isExempt: true },
      ],
      additionalVendors: ["Bluepeak Workspace Furnishings", "Cedarline Commercial Furniture"].map((tradingName, index) => ({
        vendorId: randomUUID(),
        organizationId: randomUUID(),
        organizationSlug: `${index === 0 ? "bluepeak" : "cedarline"}-demo-iravya-vendor-${tag}`,
        tradingName,
        vendorUser: { id: randomUUID(), email: `${devMode ? "dev-tejas-vendor" : "phase14-tejas-vendor"}-${index + 2}-${tag}@example.invalid`, password: randomBytes(24).toString("base64url") },
      })),
    };
    const existingOrg = await client.query(`SELECT id FROM organizations WHERE id IN ($1,$2)`, [demo.organizationId, demo.vendorOrganizationId]);
    if (existingOrg.rowCount) throw new Error("A demo tenant already exists without its fixture manifest; refusing to overwrite it");
    const platformAdmin = devMode
      ? await client.query(`SELECT id FROM users WHERE role='PLATFORM_SUPER_ADMIN'::"UserRole" AND "isActive"=true ORDER BY "createdAt" ASC LIMIT 1`)
      : await client.query(`SELECT id FROM users WHERE email=$1 AND role='PLATFORM_SUPER_ADMIN'::"UserRole"`, [fixture.platformAdminPhase15?.email ?? fixture.platformAdmin?.email]);
    if (!platformAdmin.rowCount) throw new Error("Synthetic Platform Admin is unavailable in the verified demo database");

    const passwordHashes = await Promise.all([
      demo.buyer.password,
      demo.buyerStaff.password,
      demo.vendorUser.password,
      demo.approver.password,
      demo.taxApprover.password,
      ...demo.additionalVendors.map((vendor) => vendor.vendorUser.password),
    ].map((password) => bcrypt.hash(password, 12)));
    const [buyerPasswordHash, buyerStaffPasswordHash, primaryVendorPasswordHash, approverPasswordHash, taxApproverPasswordHash, ...additionalVendorPasswordHashes] = passwordHashes;
    const now = new Date();
    const requiredBy = new Date(now.getTime() + 21 * 24 * 60 * 60 * 1000);
    // Send UTC-naive strings for PostgreSQL TIMESTAMP columns. node-postgres
    // serializes Date parameters in the host timezone, while Prisma interprets
    // these columns as UTC; explicit strings avoid shifting startsAt forward.
    const nowSql = now.toISOString().replace("T", " ").replace("Z", "");
    const requiredBySql = requiredBy.toISOString().replace("T", " ").replace("Z", "");
    const deliveryLocation = [
      "Iravya delivery details",
      "Company / site: Northstar Demo Procurement, Test Office",
      "Contact person: Demo Buyer Account",
      "Phone: +91 00000 00000 (synthetic test data)",
      "Street address: 1 Example Road, Demo District",
      "City: Test City",
      "State: Test State",
      "PIN code: 000000",
    ].join("\n");
    await client.query("BEGIN");
    try {
      await client.query(`INSERT INTO organizations (id,name,"planId","companyName","companyContactName","companyPhone","companyCity","companyState","companyPincode","updatedAt") VALUES ($1,$2,$3,$2,$4,$5,$6,$7,$8,$9)`, [demo.organizationId, "Northstar Demo Procurement", businessPlan.rows[0].id, "Demo Buyer Account", "+91 00000 00000", "Test City", "Test State", "000000", nowSql]);
      await client.query(`INSERT INTO organizations (id,name,"planId","companyName","isIravyaVendorTenant","updatedAt") VALUES ($1,$2,$3,$2,true,$4)`, [demo.vendorOrganizationId, "Aster Office Systems", businessPlan.rows[0].id, nowSql]);
      await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,'Demo Buyer Account',$3,'BUYER'::"UserRole",'PROCUREMENT_ADMIN'::"BuyerPermission",$4,$5)`, [demo.buyer.id, demo.buyer.email, buyerPasswordHash, demo.organizationId, nowSql]);
      await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,'Demo Buyer Staff',$3,'BUYER'::"UserRole",'PROCUREMENT_STAFF'::"BuyerPermission",$4,$5)`, [demo.buyerStaff.id, demo.buyerStaff.email, buyerStaffPasswordHash, demo.organizationId, nowSql]);
      await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,'Aster Vendor Test User',$3,'VENDOR'::"UserRole",'PROCUREMENT_STAFF'::"BuyerPermission",$4,$5)`, [demo.vendorUser.id, demo.vendorUser.email, primaryVendorPasswordHash, demo.vendorOrganizationId, nowSql]);
      await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,'Demo PO Approver',$3,'BUYER'::"UserRole",'PROCUREMENT_ADMIN'::"BuyerPermission",$4,$5)`, [demo.approver.id, demo.approver.email, approverPasswordHash, demo.organizationId, nowSql]);
      await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","updatedAt") VALUES ($1,$2,'Synthetic Tax Approval Test User',$3,'PLATFORM_SUPER_ADMIN'::"UserRole",'PROCUREMENT_ADMIN'::"BuyerPermission",$4)`, [demo.taxApprover.id, demo.taxApprover.email, taxApproverPasswordHash, nowSql]);
      for (const rule of demo.taxRules) {
        await client.query(`INSERT INTO iravya_procurement_tax_rules (id,code,classification,label,gst_percent,is_exempt,status,approval_reference,effective_from,created_by_user_id,approved_by_user_id,approved_at,"updated_at") VALUES ($1,$2,$3,$4,$5,$6,'APPROVED'::"IravyaProcurementTaxRuleStatus",'PHASE51_SYNTHETIC_TEST_ONLY_NOT_A_COMMERCIAL_APPROVAL',CURRENT_TIMESTAMP,$7,$8,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`, [rule.id, rule.code, rule.classification, rule.label, rule.gstPercent, rule.isExempt, platformAdmin.rows[0].id, demo.taxApprover.id]);
      }
      await client.query(`INSERT INTO vendors (id,"vendorCode","organizationId","tradingName","primaryEmail","gstNumber",status,"isIravyaProcurementOnly","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',true,$7)`, [demo.vendorId, `TD-${tag}-FURN`, demo.vendorOrganizationId, "Aster Office Systems", demo.vendorUser.email, "TEST-NOT-A-REAL-GST", nowSql]);
      await client.query(`INSERT INTO vendor_members (id,"vendorId","userId","isAdmin") VALUES ($1,$2,$3,true)`, [randomUUID(), demo.vendorId, demo.vendorUser.id]);
      for (const [index, vendor] of demo.additionalVendors.entries()) {
        await client.query(`INSERT INTO organizations (id,name,"planId","companyName","isIravyaVendorTenant","updatedAt") VALUES ($1,$2,$3,$2,true,$4)`, [vendor.organizationId, vendor.tradingName, businessPlan.rows[0].id, nowSql]);
        await client.query(`INSERT INTO users (id,email,name,"passwordHash",role,"buyerPermission","organizationId","updatedAt") VALUES ($1,$2,$3,$4,'VENDOR'::"UserRole",'PROCUREMENT_STAFF'::"BuyerPermission",$5,$6)`, [vendor.vendorUser.id, vendor.vendorUser.email, vendor.tradingName, additionalVendorPasswordHashes[index], vendor.organizationId, nowSql]);
        await client.query(`INSERT INTO vendors (id,"vendorCode","organizationId","tradingName","primaryEmail","gstNumber",status,"isIravyaProcurementOnly","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE',true,$7)`, [vendor.vendorId, `TD-${tag}-FURN-${index + 2}`, vendor.organizationId, vendor.tradingName, vendor.vendorUser.email, "TEST-NOT-A-REAL-GST", nowSql]);
        await client.query(`INSERT INTO vendor_members (id,"vendorId","userId","isAdmin") VALUES ($1,$2,$3,true)`, [randomUUID(), vendor.vendorId, vendor.vendorUser.id]);
      }
      const vendorAccounts = [
        { vendorId: demo.vendorId, vendorOrganizationId: demo.vendorOrganizationId, vendorUser: demo.vendorUser },
        ...demo.additionalVendors.map((vendor) => ({ ...vendor, vendorOrganizationId: vendor.organizationId })),
      ];
      for (const vendor of vendorAccounts) {
        const persisted = await client.query(`SELECT u."passwordHash", o.id AS "organizationId", v.id AS "vendorId" FROM users u
          JOIN organizations o ON o.id=u."organizationId"
          JOIN vendor_members vm ON vm."userId"=u.id
          JOIN vendors v ON v.id=vm."vendorId"
          WHERE u.id=$1 AND v.id=$2`, [vendor.vendorUser.id, vendor.vendorId]);
        if (persisted.rowCount !== 1
          || persisted.rows[0].organizationId !== vendor.vendorOrganizationId
          || !(await bcrypt.compare(vendor.vendorUser.password, persisted.rows[0].passwordHash))) {
          throw new Error("Synthetic vendor credential fixture failed its persisted identity/hash verification");
        }
      }

      let catalog = await client.query(`SELECT id,"isActive" FROM iravya_industry_catalogs WHERE name='Real Estate'`);
      if (!catalog.rowCount) catalog = await client.query(`INSERT INTO iravya_industry_catalogs (id,name,"isActive","sortOrder","createdAt","updatedAt") VALUES ($1,'Real Estate',true,10,$2,$2) RETURNING id,"isActive"`, [randomUUID(), nowSql]);
      if (!catalog.rows[0].isActive) throw new Error("Real Estate catalog is inactive in this disposable database; refusing to change catalog policy");
      let category = await client.query(`SELECT id,"isActive" FROM iravya_procurement_categories WHERE "catalogId"=$1 AND name='Furniture'`, [catalog.rows[0].id]);
      if (!category.rowCount) category = await client.query(`INSERT INTO iravya_procurement_categories (id,"catalogId",name,"isActive","sortOrder","createdAt","updatedAt") VALUES ($1,$2,'Furniture',true,10,$3,$3) RETURNING id,"isActive"`, [randomUUID(), catalog.rows[0].id, nowSql]);
      if (!category.rows[0].isActive) throw new Error("Furniture category is inactive in this disposable database; refusing to change catalog policy");
      for (const [position, name] of ["Executive Chairs", "Conference Tables", "Ergonomic Task Chairs", "Lockable Storage Cabinets"].entries()) {
        await client.query(`INSERT INTO iravya_procurement_items (id,"categoryId",name,"isActive","sortOrder","createdAt","updatedAt") VALUES ($1,$2,$3,true,$4,$5,$5) ON CONFLICT ("categoryId",name) DO NOTHING`, [randomUUID(), category.rows[0].id, name, position + 1, nowSql]);
      }
      await client.query(`INSERT INTO iravya_vendor_categories (id,"vendorId","categoryId","createdAt") VALUES ($1,$2,$3,$4) ON CONFLICT ("vendorId","categoryId") DO NOTHING`, [randomUUID(), demo.vendorId, category.rows[0].id, nowSql]);
      for (const vendor of demo.additionalVendors) {
        await client.query(`INSERT INTO iravya_vendor_categories (id,"vendorId","categoryId","createdAt") VALUES ($1,$2,$3,$4) ON CONFLICT ("vendorId","categoryId") DO NOTHING`, [randomUUID(), vendor.vendorId, category.rows[0].id, nowSql]);
      }
      await client.query(`INSERT INTO iravya_procurement_subscriptions (id,"organizationId",status,tier,"monthlyRequestLimit","catalogIndustries","defaultIndustry",allow_vendor_name_visibility,"startsAt","createdAt","updatedAt") VALUES ($1,$2,'ACTIVE'::"IravyaSubscriptionStatus",'PLATINUM'::"IravyaProcurementTier",50,ARRAY['Real Estate']::text[],'Real Estate',true,CURRENT_TIMESTAMP - INTERVAL '1 day',$3,$3)`, [randomUUID(), demo.organizationId, nowSql]);

      const insertRequest = async ({ requestId, requestCode, title, description, status, items, withPrices }) => {
        await client.query(`INSERT INTO iravya_service_requests (id,"requestCode","organizationId",title,industry,department,description,"deliveryLocation","requiredBy",urgency,status,"requesterId","submittedAt","approvedById","approvedAt","responseReceivedAt","availableOfferTiers","createdAt","updatedAt") VALUES ($1,$2,$3,$4,'Real Estate','Office Administration',$5,$6,$7,'STANDARD',$8::"IravyaRequestStatus",$9,$10,$11,$12,$13,$14::"IravyaOfferTier"[],$15,$15)`, [requestId, requestCode, demo.organizationId, title, description, deliveryLocation, requiredBySql, status, demo.buyer.id, nowSql, platformAdmin.rows[0].id, nowSql, withPrices ? nowSql : null, withPrices ? ["L1", "L2", "L3"] : [], nowSql]);
        for (const [index, item] of items.entries()) {
          const itemId = randomUUID();
          await client.query(`INSERT INTO iravya_service_request_items (id,"requestId",category,"itemName",quantity,unit,specification,"supplier_description","sortPosition") VALUES ($1,$2,'Furniture',$3,$4,'Nos',$5,$6,$7)`, [itemId, requestId, item.name, item.quantity, item.specification, item.details ?? null, index]);
          if (withPrices) {
            for (const [tier, unitPrice] of Object.entries(item.prices)) {
              const ruleIndex = { L1: 0, L2: 1, L3: 2 }[tier];
              const rule = demo.taxRules[ruleIndex];
              const gstInclusive = tier === "L2";
              const vendorByTier = { L1: demo.vendorId, L2: demo.additionalVendors[0].vendorId, L3: demo.additionalVendors[1].vendorId };
              await client.query(`INSERT INTO iravya_service_item_offers (id,request_item_id,tier,price,currency,show_vendor_name,vendor_id,financial_model,gst_inclusive,tax_rule_id,received_at) VALUES ($1,$2,$3::"IravyaOfferTier",$4,'INR',true,$5,'SHARED_UNIT_PRICE'::"IravyaOfferFinancialModel",$6,$7,$8)`, [randomUUID(), itemId, tier, unitPrice, vendorByTier[tier], gstInclusive, rule.id, nowSql]);
            }
          }
        }
      };

      await insertRequest({
        requestId: demo.requestId,
        requestCode: `IRV-${tag.toUpperCase()}-01`,
        title: "Furniture package for the Northstar demo workspace",
        description: "Fictional office fit-out sample for demonstrating tier comparison. All company, Vendor, contact, tax and price data in this request is synthetic test data and must not be used for a real purchase.",
        status: "RESPONSE_RECEIVED",
        withPrices: true,
        items: [
          { name: "Executive Chairs", quantity: 12, specification: "High-back ergonomic chair; adjustable arms and lumbar support; black finish.", details: "Breathable mesh back, height and tilt adjustment, five-year sample warranty, and assembly included.", prices: { L1: 8500, L2: 9800, L3: 12400 } },
          { name: "Conference Tables", quantity: 1, specification: "Ten-seat conference table; cable management and power access required.", details: "Modular boardroom table with integrated cable ports and edge protection.", prices: { L1: 38500, L2: 46200, L3: 58900 } },
          { name: "Ergonomic Task Chairs", quantity: 12, specification: "Adjustable task chair with lumbar support and breathable mesh back.", details: "Height, tilt, and lumbar adjustment; durable casters suitable for daily office use.", prices: { L1: 7200, L2: 8900, L3: 10900 } },
          { name: "Lockable Storage Cabinets", quantity: 4, specification: "Steel storage cabinet with four shelves and key lock.", details: "Powder-coated finish, two keys, and anti-tip wall-fixing kit included.", prices: { L1: 12400, L2: 14800, L3: 17900 } },
        ],
      });
      await insertRequest({
        requestId: demo.pricingRequestId,
        requestCode: `IRV-${tag.toUpperCase()}-02`,
        title: "Reception and visitor seating",
        description: "Fictional reception-area sample with quantities and specifications ready for tier-specific Vendor, Unit Price, and tax-rule entry. No commercial or tax approval is implied.",
        status: "APPROVED",
        withPrices: false,
        items: [
          { name: "Executive Chairs", quantity: 6, specification: "Visitor seating with upholstered seat and durable frame." },
          { name: "Conference Tables", quantity: 1, specification: "Compact reception meeting table, 6-seat capacity." },
        ],
      });
      await insertRequest({
        requestId: demo.draftRequestId,
        requestCode: `IRV-${tag.toUpperCase()}-03`,
        title: "Unpriced multi-item offer draft",
        description: "Synthetic request reserved for testing partial and complete tier offers.",
        status: "APPROVED",
        withPrices: false,
        items: [
          { name: "Executive Chairs", quantity: 6, specification: "Synthetic draft chair item." },
          { name: "Conference Tables", quantity: 1, specification: "Synthetic draft table item." },
        ],
      });
      await insertRequest({
        requestId: demo.mixedRequestId,
        requestCode: `IRV-PHASE31-${tag.toUpperCase()}-MIXED`,
        title: "Mixed-Vendor workspace supply sample",
        description: "Fictional workflow sample for testing selection of different Vendors across items. All data is synthetic and no purchase or supplier commitment exists.",
        status: "APPROVED",
        withPrices: false,
        items: [
          { name: "Executive Chairs", quantity: 2, specification: "Sample high-back chair with adjustable lumbar support and black mesh finish." },
          { name: "Conference Tables", quantity: 1, specification: "Sample eight-seat conference table with cable access." },
          { name: "Lockable Storage Cabinets", quantity: 3, specification: "Sample steel cabinet, four shelves, lock and two keys." },
        ],
      });
      const seededTaxOffers = await client.query(
        `SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE o.financial_model='SHARED_UNIT_PRICE' AND o.vendor_id IS NOT NULL
            AND o.gst_inclusive IS NOT NULL AND r.status='APPROVED'
            AND r.approved_by_user_id IS NOT NULL AND r.approved_at IS NOT NULL)::int AS ready
         FROM iravya_service_item_offers o
         JOIN iravya_service_request_items i ON i.id=o.request_item_id
         JOIN iravya_procurement_tax_rules r ON r.id=o.tax_rule_id
         WHERE i."requestId"=$1`,
        [demo.requestId],
      );
      if (Number(seededTaxOffers.rows[0]?.total) !== 12 || Number(seededTaxOffers.rows[0]?.ready) !== 12) {
        throw new Error(`Synthetic Procurement fixture tax links are incomplete (expected 12, found ${seededTaxOffers.rows[0]?.ready ?? 0})`);
      }
      await client.query(`INSERT INTO iravya_service_messages (id,request_id,sender_role,sender_name,message,created_at) VALUES ($1,$2,'BUYER','Demo Buyer Account',$3,$4),($5,$2,'PLATFORM','Iravya Procurement',$6,$4)`, [randomUUID(), demo.requestId, "Please confirm delivery, installation, warranty coverage, and whether the listed prices are GST inclusive or exclusive for each tier.", nowSql, randomUUID(), "Delivery and installation are included in this synthetic sample. Each tier shows its own GST treatment; tax rules are test-only and do not represent an approved commercial policy."]);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    }

    fixture[demoKey] = demo;
    if (devMode) {
      fixture.database = expected.database;
      fixture.systemId = expected.systemId;
    }
    pendingManifestPath = `${fixturePath}.${process.pid}.pending`;
    await writeFile(pendingManifestPath, JSON.stringify(fixture, null, 2), { flag: "wx", mode: 0o600 });
    await rename(pendingManifestPath, fixturePath);
    pendingManifestPath = undefined;
    console.log("Created synthetic Iravya Procurement requests and mapped Real Estate/Furniture catalog data in the verified isolated database.");
  }
} finally {
  if (pendingManifestPath) await import("node:fs/promises").then(({ unlink }) => unlink(pendingManifestPath).catch(() => {}));
  await client.end();
}
