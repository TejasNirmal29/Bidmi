import { randomUUID } from "node:crypto";
import { readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import dotenv from "dotenv";
import pg from "pg";

const { Client } = pg;
const repoRoot = path.resolve(process.cwd(), "..");
const backendRoot = process.cwd();
const devEnv = dotenv.parse(await readFile(path.join(backendRoot, ".env.development"), "utf8"));
const databaseUrl = devEnv.DATABASE_URL;
if (!databaseUrl) throw new Error("Development DATABASE_URL is missing");

const target = new URL(databaseUrl);
if (!new Set(["postgres:", "postgresql:"]).has(target.protocol)
  || !new Set(["localhost", "127.0.0.1", "::1"]).has(target.hostname)
  || Number(target.port || 5432) !== 5432
  || target.pathname.slice(1) !== "bidmi_dev"
  || decodeURIComponent(target.username) !== "postgres") {
  throw new Error("Demo expansion is allowlisted only for the local bidmi_dev database");
}

const fixturePath = path.join(repoRoot, ".phase14-local", "iravya-dev-demo-accounts.json");
const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
const demo = fixture.iravyaDemo;
const expectedSystemId = "7604123028049845320";
if (!demo || fixture.database !== "bidmi_dev" || fixture.systemId !== expectedSystemId) {
  throw new Error("The Tejas demo manifest does not match the allowlisted development database");
}

const catalogItems = [
  "Height-Adjustable Workstations",
  "Reception Desks",
  "Modular Conference Tables",
  "Visitor Lounge Seating",
  "Mobile Pedestal Drawers",
  "Steel Filing Cabinets",
  "Training Room Chairs",
  "Office Bookcases",
];
const draftRequests = [
  {
    suffix: "04",
    title: "Workspace desks and storage",
    description: "Synthetic draft for demonstrating a multi-item office furniture request. No Vendor prices or approvals are included.",
    items: [
      { name: "Height-Adjustable Workstations", quantity: "8", specification: "Height-adjustable workstation with cable tray and modesty panel." },
      { name: "Mobile Pedestal Drawers", quantity: "8", specification: "Three-drawer mobile pedestal with central lock and casters." },
      { name: "Steel Filing Cabinets", quantity: "3", specification: "Four-drawer lockable steel filing cabinet with anti-tip feature." },
    ],
  },
  {
    suffix: "05",
    title: "Reception seating and front desk",
    description: "Synthetic draft for demonstrating reception furniture procurement. No Vendor prices or approvals are included.",
    items: [
      { name: "Reception Desks", quantity: "1", specification: "Accessible reception desk with cable management and visitor-facing counter." },
      { name: "Visitor Lounge Seating", quantity: "6", specification: "Commercial visitor lounge seats with wipe-clean upholstery." },
      { name: "Office Bookcases", quantity: "2", specification: "Freestanding office bookcase with five adjustable shelves." },
    ],
  },
  {
    suffix: "06",
    title: "Training room furniture",
    description: "Synthetic draft for demonstrating training-room furniture procurement. No Vendor prices or approvals are included.",
    items: [
      { name: "Modular Conference Tables", quantity: "4", specification: "Modular training table with lockable casters and cable access." },
      { name: "Training Room Chairs", quantity: "24", specification: "Stackable training chair with durable frame and floor-safe feet." },
      { name: "Mobile Pedestal Drawers", quantity: "2", specification: "Three-drawer mobile pedestal for instructor workstations." },
    ],
  },
];

const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 3000 });
let pendingManifestPath;
await client.connect();
try {
  await client.query("SET TIME ZONE 'UTC'");
  const { rows: [identity] } = await client.query(`
    SELECT current_database() AS database_name, current_user AS database_user,
      regexp_replace(inet_server_addr()::text, '/(32|128)$', '') AS server_address, inet_server_port() AS server_port,
      (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier
  `);
  if (identity.database_name !== "bidmi_dev"
    || identity.database_user !== "postgres"
    || !new Set(["127.0.0.1", "::1"]).has(identity.server_address)
    || Number(identity.server_port) !== 5432
    || identity.system_identifier !== expectedSystemId) {
    throw new Error("Connected PostgreSQL identity does not match the explicit development database allowlist");
  }

  const requiredMigrations = [
    "20261031120000_iravya_item_vendor_po_link",
    "20261031130000_iravya_customer_price_gst_flag",
    "20261031140000_allow_vendor_link_without_private_po_cost",
    "20261102120000_iravya_tier_price_tax_configuration",
  ];
  const migrations = await client.query(
    `SELECT migration_name FROM "_prisma_migrations" WHERE migration_name = ANY($1::text[]) AND finished_at IS NOT NULL AND rolled_back_at IS NULL`,
    [requiredMigrations],
  );
  if (migrations.rowCount !== requiredMigrations.length) throw new Error("Required schema is missing; the demo expansion never runs migrations");

  const { rows: buyerRows } = await client.query(
    `SELECT id FROM users WHERE id=$1 AND email=$2 AND "organizationId"=$3 AND role='BUYER'::"UserRole"`,
    [demo.buyer.id, demo.buyer.email, demo.organizationId],
  );
  if (buyerRows.length !== 1) throw new Error("The Tejas demo Buyer does not match the manifest; refusing to add records");
  const { rows: categoryRows } = await client.query(`
    SELECT c.id FROM iravya_procurement_categories c
    JOIN iravya_industry_catalogs i ON i.id=c."catalogId"
    WHERE i.name='Real Estate' AND i."isActive"=true AND c.name='Furniture' AND c."isActive"=true
  `);
  if (categoryRows.length !== 1) throw new Error("Active Real Estate/Furniture catalog entry was not found");
  const categoryId = categoryRows[0].id;

  await client.query("BEGIN");
  try {
    for (const [index, name] of catalogItems.entries()) {
      await client.query(`
        INSERT INTO iravya_procurement_items (id,"categoryId",name,"isActive","sortOrder","createdAt","updatedAt")
        VALUES ($1,$2,$3,true,$4,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
        ON CONFLICT ("categoryId",name) DO NOTHING
      `, [randomUUID(), categoryId, name, 20 + index]);
    }

    for (const request of draftRequests) {
      const requestCode = `IRV-DEMO-${request.suffix}`;
      let { rows: requestRows } = await client.query(`
        INSERT INTO iravya_service_requests
          (id,"requestCode","organizationId",title,industry,department,description,"deliveryLocation","requiredBy",urgency,status,"requesterId","createdAt","updatedAt")
        VALUES ($1,$2,$3,$4,'Real Estate','Office Administration',$5,$6,CURRENT_TIMESTAMP + INTERVAL '30 days','STANDARD','DRAFT'::"IravyaRequestStatus",$7,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
        ON CONFLICT ("organizationId","requestCode") DO NOTHING
        RETURNING id,title,status,"requesterId"
      `, [randomUUID(), requestCode, demo.organizationId, request.title, request.description, "Northstar Demo Procurement, synthetic test office; 1 Example Road, Test City, 000000", demo.buyer.id]);
      if (!requestRows.length) {
        ({ rows: requestRows } = await client.query(
          `SELECT id,title,status,"requesterId" FROM iravya_service_requests WHERE "organizationId"=$1 AND "requestCode"=$2`,
          [demo.organizationId, requestCode],
        ));
      }
      const storedRequest = requestRows[0];
      if (!storedRequest || storedRequest.title !== request.title || storedRequest.status !== "DRAFT" || storedRequest.requesterId !== demo.buyer.id) {
        throw new Error(`Existing demo request ${requestCode} differs from the expected synthetic draft; refusing to alter it`);
      }
      const { rows: existingItems } = await client.query(
        `SELECT "itemName",quantity::text,specification FROM iravya_service_request_items WHERE "requestId"=$1`,
        [storedRequest.id],
      );
      for (const item of request.items) {
        const existing = existingItems.find((row) => row.itemName === item.name);
        if (existing) {
          if (Number(existing.quantity) !== Number(item.quantity) || existing.specification !== item.specification) {
            throw new Error(`Existing item ${item.name} in ${requestCode} differs from the expected demo data`);
          }
          continue;
        }
        await client.query(`
          INSERT INTO iravya_service_request_items
            (id,"requestId",category,"itemName",quantity,unit,specification,"sortPosition")
          VALUES ($1,$2,'Furniture',$3,$4,'Nos',$5,$6)
        `, [randomUUID(), storedRequest.id, item.name, item.quantity, item.specification, existingItems.length]);
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }

  fixture.additionalProcurementSeedV1 = {
    catalogItems,
    requestCodes: draftRequests.map(({ suffix }) => `IRV-DEMO-${suffix}`),
  };
  pendingManifestPath = `${fixturePath}.${process.pid}.pending`;
  await writeFile(pendingManifestPath, JSON.stringify(fixture, null, 2), { flag: "wx", mode: 0o600 });
  await rename(pendingManifestPath, fixturePath);
  pendingManifestPath = undefined;
  console.log(`Added or verified ${catalogItems.length} catalog items and ${draftRequests.length} synthetic draft requests for the Tejas demo Buyer.`);
} finally {
  if (pendingManifestPath) await import("node:fs/promises").then(({ unlink }) => unlink(pendingManifestPath).catch(() => {}));
  await client.end();
}
