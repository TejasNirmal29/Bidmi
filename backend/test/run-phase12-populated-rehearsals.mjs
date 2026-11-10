import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

// Phase 12 owns a fresh PostgreSQL cluster and synthetic databases only.
// Never load .env files or inherit application/database/provider credentials.
const { Client } = pg;
const testDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(testDir, "..");
const repoDir = path.resolve(backendDir, "..");
const migrationsDir = path.join(backendDir, "prisma", "migrations");
const pgRoot = process.env.BIDMI_TEST_POSTGRES_BIN || "C:\\Program Files\\PostgreSQL";
const safeEnv = {};
for (const key of ["PATH", "Path", "SystemRoot", "WINDIR", "ComSpec", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "USERPROFILE"]) {
  if (process.env[key]) safeEnv[key] = process.env[key];
}
const instanceId = `phase13-${randomUUID()}`;
const role = `bidmi_test_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
const workspace = await mkdtemp(path.join(repoDir, ".phase13-pg-"));
const dataDir = path.join(workspace, "data");
const logPath = path.join(workspace, "postgres.log");
const platform = process.platform;
let serverStarted = false;
let failure;

async function binary(name) {
  let versions = [];
  try { versions = (await readdir(pgRoot, { withFileTypes: true })).filter((x) => x.isDirectory() && /^\d+$/.test(x.name)).sort((a, b) => Number(b.name) - Number(a.name)); } catch {}
  for (const version of versions) {
    const candidate = path.join(pgRoot, version.name, "bin", `${name}${platform === "win32" ? ".exe" : ""}`);
    try { await stat(candidate); return candidate; } catch {}
  }
  if (process.env.BIDMI_TEST_POSTGRES_BIN) {
    const candidate = path.join(pgRoot, `${name}${platform === "win32" ? ".exe" : ""}`);
    await stat(candidate);
    return candidate;
  }
  return name;
}

function capture(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: backendDir, env: safeEnv, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, ...options });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code: code ?? (signal ? 1 : 0), stdout, stderr }));
  });
}

async function reservePort() {
  const server = net.createServer();
  const requestedPort = process.env.BIDMI_PHASE13_PORT ? Number(process.env.BIDMI_PHASE13_PORT) : 0;
  if (!Number.isInteger(requestedPort) || requestedPort < 0 || requestedPort > 65_535 || (requestedPort > 0 && requestedPort < 10_000)) {
    throw new Error("BIDMI_PHASE13_PORT must be a loopback high port from 10000 to 65535");
  }
  await new Promise((resolve, reject) => server.once("error", reject).listen(requestedPort, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  if (port < 10_000) throw new Error("OS-assigned port is below the disposable high-port range");
  return port;
}

const [initdb, pgCtl, pgControlData, psql, pgDump, pgRestore] = await Promise.all(["initdb", "pg_ctl", "pg_controldata", "psql", "pg_dump", "pg_restore"].map(binary));
const port = await reservePort();
const adminUrl = `postgresql://${role}@127.0.0.1:${port}/postgres`;
const childEnv = { ...safeEnv, NODE_ENV: "test", BIDMI_TEST_INSTANCE_ID: instanceId };
let systemId;
let caseNumber = 0;
const results = [];
const evidencePath = path.join(repoDir, "docs", "billing", `PHASE13_MIGRATION_REHEARSAL_EVIDENCE_${instanceId}.json`);
const migrations = (await readdir(migrationsDir, { withFileTypes: true })).filter((x) => x.isDirectory()).map((x) => x.name).sort();
const openClients = new Set();

function assertIdentity(identity, database) {
  const address = identity.address?.replace(/^::ffff:/i, "").replace(/\/(32|128)$/, "");
  if (identity.db !== database || identity.role !== role || address !== "127.0.0.1" || Number(identity.port) !== port || identity.system_id !== systemId || identity.marker !== instanceId) {
    throw new Error(`Disposable PostgreSQL identity mismatch for ${database}`);
  }
}

async function connect(database) {
  const client = new Client({ connectionString: `postgresql://${role}@127.0.0.1:${port}/${database}`, connectionTimeoutMillis: 4000 });
  await client.connect();
  openClients.add(client);
  client.once("end", () => openClients.delete(client));
  const { rows: [identity] } = await client.query(`SELECT current_database() AS db,current_user AS role,inet_server_addr()::text AS address,inet_server_port() AS port,(SELECT system_identifier::text FROM pg_control_system()) AS system_id,current_setting('bidmi.test_instance',true) AS marker`);
  assertIdentity(identity, database);
  return client;
}

async function createDatabase(name) {
  const admin = new Client({ connectionString: adminUrl, connectionTimeoutMillis: 4000 });
  await admin.connect();
  try { await admin.query(`CREATE DATABASE "${name}"`); } finally { await admin.end(); }
  const check = await connect(name);
  await check.end();
}

async function applyMigration(database, name) {
  const verified = await connect(database);
  await verified.end();
  const result = await capture(psql, ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", `postgresql://${role}@127.0.0.1:${port}/${database}`, "-f", path.join(migrationsDir, name, "migration.sql")]);
  if (result.code !== 0) throw new Error(`${name} failed on ${database}: ${result.stderr.slice(-1800)}`);
}

async function applyPrefix(database, target) {
  const index = migrations.indexOf(target);
  if (index < 0) throw new Error(`Target migration is missing: ${target}`);
  for (const name of migrations.slice(0, index)) await applyMigration(database, name);
}

async function verifyCatalogIntegrity(client, label) {
  const result = await client.query(`SELECT count(*)::int AS invalid FROM pg_constraint WHERE contype IN ('f','c') AND NOT convalidated`);
  if (result.rows[0].invalid !== 0) throw new Error(`${label} has unvalidated foreign-key or check constraints: ${result.rows[0].invalid}`);
  return true;
}

async function insertDynamic(client, table, values) {
  const { rows } = await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1", [table]);
  const present = new Set(rows.map((r) => r.column_name));
  const entries = Object.entries(values).filter(([key, value]) => present.has(key) && value !== undefined);
  if (!entries.length) throw new Error(`No fixture columns found for ${table}`);
  const sql = `INSERT INTO "${table}" (${entries.map(([key]) => `"${key}"`).join(",")}) VALUES (${entries.map((_, i) => `$${i + 1}`).join(",")})`;
  await client.query(sql, entries.map(([, value]) => value));
}

async function insertLegacyBase(client, { org = false, scoreFields = false, roundFields = false, comparison = false } = {}) {
  const orgId = org ? (await client.query(`SELECT id FROM organizations WHERE slug='default' LIMIT 1`)).rows[0]?.id : undefined;
  if (org && !orgId) throw new Error("Synthetic default organization missing before tenancy-scoped fixture insertion");
  await insertDynamic(client, "users", { id: "p12-user", email: "phase12.synthetic@example.invalid", name: "Phase 12 Synthetic", passwordHash: "synthetic-only", role: "BUYER", organizationId: orgId, updatedAt: new Date() });
  await insertDynamic(client, "vendors", { id: "p12-vendor", vendorCode: "P12-VEN", tradingName: "Phase 12 Synthetic Vendor", legalName: "Synthetic Vendor Ltd", supplyCategory: "Synthetic", primaryEmail: "vendor-phase12@example.invalid", organizationId: orgId, updatedAt: new Date() });
  await insertDynamic(client, "rfqs", {
    id: "p12-rfq", rfqCode: "P12-RFQ", title: "Synthetic migration rehearsal", category: "Synthetic", requestingDept: "Test", createdById: "p12-user", organizationId: orgId,
    technicalScoreWeight: scoreFields ? 37 : undefined, commercialScoreWeight: scoreFields ? 63 : undefined,
    currentBidRound: roundFields ? 3 : undefined, maxBidRounds: roundFields ? 3 : undefined,
    commercialComparisonMode: comparison ? "GRAND_TOTAL" : undefined, updatedAt: new Date(),
  });
}

async function defaultOrgId(client) {
  const row = (await client.query(`SELECT id FROM organizations WHERE slug='default' LIMIT 1`)).rows[0];
  if (!row) throw new Error("Synthetic default organization is missing");
  return row.id;
}

async function insertSyntheticPo(client, { id = "p13-po", rfqId = "p13-rfq", parentPoId = null, status = "ISSUED", submittedByUserId, approvedByUserId } = {}) {
  const organizationTableExists = (await client.query(`SELECT to_regclass('public.organizations') IS NOT NULL AS exists`)).rows[0].exists;
  return insertDynamic(client, "purchase_orders", {
    id, poCode: id.toUpperCase(), rfqId, vendorId: "p12-vendor", organizationId: organizationTableExists ? await defaultOrgId(client) : undefined,
    subtotalAmount: "100.00", totalGstAmount: "18.00", netPayableAmount: "118.00", status, parentPoId,
    submittedByUserId, approvedByUserId, updatedAt: new Date(),
  });
}

const cases = [
  {
    id: "notification-orphans", target: "20260613120000_entity_counter_notification_fk",
    setup: async (c) => {
      await insertDynamic(c, "users", { id: "p12-user", email: "phase12.synthetic@example.invalid", name: "Synthetic", passwordHash: "synthetic-only", role: "BUYER", updatedAt: new Date() });
      await c.query(`INSERT INTO notifications (id,"userId",title,"bodyText") VALUES ('p12-notif-valid','p12-user','Synthetic','Valid'),('p12-notif-orphan','p12-missing-user','Synthetic','Orphan')`);
    },
    measure: async (c) => (await c.query(`SELECT count(*)::int AS rows,coalesce(string_agg(id,',' ORDER BY id),'') AS ids FROM notifications`)).rows[0],
    verify: (before, after) => { if (before.rows !== 2 || after.rows !== 1 || after.ids !== "p12-notif-valid") throw new Error("Notification orphan cleanup did not match the expected deletion"); },
  },
  {
    id: "weighted-score-removal", target: "20260817120000_drop_weighted_evaluation_scores",
    setup: async (c) => {
      await insertLegacyBase(c, { scoreFields: true });
      await insertDynamic(c, "bid_rankings", { id: "p12-ranking", rfqId: "p12-rfq", vendorId: "p12-vendor", rankLabel: "L1", quotedAmount: "125.00", technicalScore: "81.50", commercialScore: "90.00", totalScore: "86.10" });
    },
    measure: async (c) => {
      const record = (await c.query(`SELECT id,"quotedAmount"::text AS amount FROM bid_rankings WHERE id='p12-ranking'`)).rows[0] ?? null;
      const cols = await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND ((table_name='rfqs' AND column_name IN ('technicalScoreWeight','commercialScoreWeight')) OR (table_name='bid_rankings' AND column_name IN ('technicalScore','commercialScore','totalScore'))) `);
      return { record, scoreColumns: cols.rows[0].n };
    },
    verify: (before, after) => { if (!before.record || after.record?.id !== before.record.id || after.record.amount !== before.record.amount || before.scoreColumns !== 5 || after.scoreColumns !== 0) throw new Error("Weighted score removal changed business rows or failed to drop the expected columns"); },
  },
  {
    id: "clarifications-removal", target: "20260817140000_drop_clarifications_open_negotiations",
    setup: async (c) => { await insertLegacyBase(c); await c.query(`INSERT INTO clarifications (id,"rfqId","vendorId","questionText") VALUES ('p12-clarification','p12-rfq','p12-vendor','Synthetic question')`); },
    measure: async (c) => {
      const table = await c.query(`SELECT to_regclass('public.clarifications') IS NOT NULL AS exists`);
      const rows = table.rows[0].exists ? (await c.query(`SELECT count(*)::int AS n FROM clarifications`)).rows[0].n : 0;
      const cols = await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='rfqs' AND column_name='allowClarifications'`);
      const rfq = (await c.query(`SELECT id FROM rfqs WHERE id='p12-rfq'`)).rows.length;
      return { tableExists: table.rows[0].exists, clarificationRows: rows, allowColumn: cols.rows[0].n, rfqRows: rfq };
    },
    verify: (before, after) => { if (!before.tableExists || before.clarificationRows !== 1 || before.allowColumn !== 1 || after.tableExists || after.clarificationRows !== 0 || after.allowColumn !== 0 || after.rfqRows !== 1) throw new Error("Clarification removal did not match expected object and row changes"); },
  },
  {
    id: "bid-round-consolidation", target: "20260819120000_remove_bid_rounds",
    setup: async (c) => {
      await insertLegacyBase(c, { roundFields: true, comparison: true });
      await insertDynamic(c, "rfq_line_items", { id: "p12-rfq-line", rfqId: "p12-rfq", lineCode: "SYN-1", name: "Synthetic item", quantity: "1", uom: "EA" });
      const quotes = [
        ["p12-q-draft", "P12-Q-D", 1, "DRAFT", "1.00"],
        ["p12-q-high", "P12-Q-H", 2, "SUBMITTED", "120.00"],
        ["p12-q-low", "P12-Q-L", 3, "REVISED", "100.00"],
      ];
      for (const [id, code, round, status, amount] of quotes) {
        await insertDynamic(c, "quotations", { id, quotationCode: code, rfqId: "p12-rfq", vendorId: "p12-vendor", organizationId: undefined, bidRoundNumber: round, status, subtotalAmount: amount, grandTotal: amount, submittedAt: status === "DRAFT" ? null : new Date(`2026-01-0${round}T00:00:00Z`), updatedAt: new Date() });
        await insertDynamic(c, "quotation_lines", { id: `${id}-line`, quotationId: id, rfqLineItemId: "p12-rfq-line", quantity: "1", unitPrice: amount, lineTotal: amount });
      }
      for (const [id, round] of [["p12-round-1", 1], ["p12-round-2", 2], ["p12-round-3", 3]]) await insertDynamic(c, "bid_rounds", { id, rfqId: "p12-rfq", roundNumber: round, status: "OPEN", updatedAt: new Date() });
      for (const [id, round, rank] of [["p12-rank-high", 2, 2], ["p12-rank-low", 3, 1]]) await insertDynamic(c, "bid_rankings", { id, rfqId: "p12-rfq", vendorId: "p12-vendor", rankLabel: `L${rank}`, rankPosition: rank, quotedAmount: rank === 1 ? "100.00" : "120.00", bidRoundNumber: round, sourceBidRound: round });
    },
    measure: async (c) => {
      const quotes = await c.query(`SELECT id,status::text AS status,"grandTotal"::text AS amount FROM quotations ORDER BY id`);
      const quoteLines = await c.query(`SELECT id FROM quotation_lines ORDER BY id`);
      const ranks = await c.query(`SELECT id,"rankPosition" FROM bid_rankings ORDER BY id`);
      const rounds = await c.query(`SELECT to_regclass('public.bid_rounds') IS NOT NULL AS exists`);
      const columns = await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND ((table_name='rfqs' AND column_name IN ('currentBidRound','maxBidRounds')) OR (table_name='quotations' AND column_name='bidRoundNumber') OR (table_name='bid_rankings' AND column_name IN ('bidRoundNumber','sourceBidRound'))) `);
      return { quoteIds: quotes.rows.map((r) => r.id), statuses: quotes.rows.map((r) => r.status), quoteLines: quoteLines.rows.map((r) => r.id), rankingIds: ranks.rows.map((r) => r.id), roundsExist: rounds.rows[0].exists, roundColumns: columns.rows[0].n };
    },
    verify: (before, after) => {
      if (before.quoteIds.length !== 3 || before.quoteLines.length !== 3 || before.rankingIds.length !== 2 || !before.roundsExist || before.roundColumns !== 5) throw new Error("Bid-round fixture baseline is incomplete");
      if (after.quoteIds.join() !== "p12-q-low" || after.quoteLines.join() !== "p12-q-low-line" || after.rankingIds.join() !== "p12-rank-low" || after.roundsExist || after.roundColumns !== 0) throw new Error("Bid-round consolidation selected unexpected historical records");
    },
  },
  {
    id: "tenancy-conversion", target: "20260826120000_saas_tenancy_plans",
    setup: async (c) => {
      await insertDynamic(c, "platform_config", { id: 1, companyName: "Phase 12 Synthetic Company", companyLogoUrl: "/synthetic/logo.png", companyAddress: "Synthetic address", companyCity: "Test City", companyState: "Test State", companyPincode: "000000", companyPhone: "0000000000", companyGstNumber: "SYNTHETIC-GST", companyContactName: "Synthetic Contact", poLetterheadUrl: "/synthetic/letterhead.png", poFooterImageUrl: "/synthetic/footer.png", poRequireApproval: false, poApprovalThreshold: "1234.50", poDefaultTerms: "Synthetic terms", defaultCurrency: "INR", defaultGstPercent: "18", rfqCodePrefix: "S-RFQ", poCodePrefix: "S-PO", vendorCodePrefix: "S-VEN", quotationCodePrefix: "S-QUO", submissionReminderLeadHours: 17, allowVendorSelfRegistration: true, defaultNegotiationMaxRounds: 4, requireMfaBuyers: true, requireMfaVendors: true, rfqCategories: ["Synthetic"], departments: ["Synthetic"], departmentCategories: { Synthetic: ["Synthetic"] }, updatedAt: new Date() });
      await insertLegacyBase(c);
      await c.query(`INSERT INTO notifications (id,"userId",title,"bodyText") VALUES ('p12-notification','p12-user','Synthetic','Tenant conversion fixture')`);
      await c.query(`INSERT INTO entity_counters ("entityType",year,"lastValue") VALUES ('SYNTHETIC',2026,9)`);
    },
    measure: async (c) => {
      const organizationsExist = (await c.query(`SELECT to_regclass('public.organizations') IS NOT NULL AS exists`)).rows[0].exists;
      const org = organizationsExist ? (await c.query(`SELECT id,name,"companyName","companyGstNumber","poApprovalThreshold"::text AS threshold,"rfqCodePrefix", "allowVendorSelfRegistration" FROM organizations WHERE id='org_default_bidmi'`)).rows[0] ?? null : null;
      const tables = ["users", "vendors", "rfqs", "notifications", "entity_counters"];
      const ownership = {};
      for (const table of tables) {
        const { rows: cols } = await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 AND column_name='organizationId'`, [table]);
        if (!cols[0].n) { ownership[table] = null; continue; }
        const predicate = table === "entity_counters" ? `"entityType"='SYNTHETIC' AND year=2026` : `id LIKE 'p12-%'`;
        ownership[table] = (await c.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE "organizationId"='org_default_bidmi')::int AS assigned FROM "${table}" WHERE ${predicate}`)).rows[0];
      }
      const platformConfig = await c.query(`SELECT to_regclass('public.platform_config') IS NOT NULL AS exists`);
      return { org, ownership, platformConfigExists: platformConfig.rows[0].exists };
    },
    verify: (before, after) => {
      if (before.org || !before.platformConfigExists || Object.values(before.ownership).some((v) => v !== null)) throw new Error("Tenancy fixture did not represent the pre-conversion schema");
      if (after.org?.name !== "Phase 12 Synthetic Company" || after.org.companyGstNumber !== "SYNTHETIC-GST" || after.org.threshold !== "1234.50" || after.org.rfqCodePrefix !== "S-RFQ" || after.org.allowVendorSelfRegistration !== true || after.platformConfigExists) throw new Error("Platform configuration was not copied into the default organization as expected");
      for (const [table, value] of Object.entries(after.ownership)) if (!value || value.n !== 1 || value.assigned !== 1) throw new Error(`Tenant ownership backfill failed for ${table}`);
    },
  },
  {
    id: "isolation-hardening-dedup", target: "20260827120000_isolation_hardening",
    setup: async (c) => {
      await insertLegacyBase(c, { org: true });
      for (const [id, name] of [["p12-line-a", "Synthetic item"], ["p12-line-z", "Duplicate synthetic item"]]) await insertDynamic(c, "rfq_line_items", { id, rfqId: "p12-rfq", lineCode: "SYN-1", name, quantity: "1", uom: "EA" });
      await insertDynamic(c, "quotations", { id: "p12-quote", quotationCode: "P12-QUOTE", rfqId: "p12-rfq", vendorId: "p12-vendor", organizationId: "org_default_bidmi", subtotalAmount: "10", grandTotal: "10", updatedAt: new Date() });
      for (const [id, rfqLineItemId] of [["p12-quote-line-a", "p12-line-a"], ["p12-quote-line-z", "p12-line-a"], ["p12-quote-line-rfq-z", "p12-line-z"]]) await insertDynamic(c, "quotation_lines", { id, quotationId: "p12-quote", rfqLineItemId, quantity: "1", unitPrice: "10", lineTotal: "10" });
      await insertDynamic(c, "department_budgets", { id: "p12-budget", organizationId: "org_default_bidmi", department: "Synthetic", year: 2026, periodType: "YEAR", updatedAt: new Date() });
      await insertDynamic(c, "department_budget_lines", { id: "p12-budget-line", budgetId: "p12-budget", category: "Synthetic", amount: "1000" });
      await insertDynamic(c, "budget_transactions", { id: "p12-transaction", budgetLineId: "p12-budget-line", type: "COMMIT", amount: "10", department: "Synthetic", category: "Synthetic", year: 2026 });
    },
    measure: async (c) => {
      const lineIds = (await c.query(`SELECT id FROM rfq_line_items WHERE "rfqId"='p12-rfq' ORDER BY id`)).rows.map((r) => r.id);
      const quoteLineIds = (await c.query(`SELECT id FROM quotation_lines ORDER BY id`)).rows.map((r) => r.id);
      const hasOrg = (await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='budget_transactions' AND column_name='organizationId'`)).rows[0].n > 0;
      const txSql = hasOrg ? `SELECT id,"organizationId" FROM budget_transactions WHERE id='p12-transaction'` : `SELECT id,NULL::text AS "organizationId" FROM budget_transactions WHERE id='p12-transaction'`;
      const tx = (await c.query(txSql)).rows[0] ?? null;
      const duplicateCount = (await c.query(`SELECT count(*)::int AS n FROM rfq_line_items WHERE "lineCode"='SYN-1' GROUP BY "rfqId" HAVING count(*)>1`)).rows[0]?.n ?? 0;
      return { lineIds, quoteLineIds, transaction: tx, duplicateCount };
    },
    verify: (before, after) => {
      if (before.lineIds.length !== 2 || before.quoteLineIds.length !== 3 || before.transaction?.organizationId !== null) throw new Error("Isolation-hardening fixture baseline is incomplete");
      if (after.lineIds.join() !== "p12-line-a" || after.quoteLineIds.join() !== "p12-quote-line-a" || after.transaction?.organizationId !== "org_default_bidmi" || after.duplicateCount !== 0) throw new Error("Isolation hardening did not deduplicate and backfill the expected synthetic rows");
    },
  },
  {
    id: "spend-dedupe-exact-predecessor", target: "20260903140000_spend_unique_dedupe",
    setup: async (c) => {
      await insertLegacyBase(c, { org: true });
      const organizationId = (await c.query(`SELECT id FROM organizations WHERE slug='default' LIMIT 1`)).rows[0].id;
      await insertDynamic(c, "department_budgets", { id: "p12-budget", organizationId, department: "Synthetic", year: 2026, periodType: "YEAR", updatedAt: new Date() });
      await insertDynamic(c, "department_budget_lines", { id: "p12-budget-line", budgetId: "p12-budget", category: "Synthetic", amount: "1000" });
      await insertDynamic(c, "purchase_orders", { id: "p12-po", poCode: "P12-PO", rfqId: "p12-rfq", vendorId: "p12-vendor", organizationId, subtotalAmount: "10", totalGstAmount: "0", netPayableAmount: "10", updatedAt: new Date() });
      await insertDynamic(c, "budget_transactions", { id: "p12-spend", organizationId, budgetLineId: "p12-budget-line", purchaseOrderId: "p12-po", type: "SPEND", amount: "10", department: "Synthetic", category: "Synthetic", year: 2026 });
      const index = await c.query(`SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='budget_transactions_po_spend_unique'`);
      if (index.rows.length !== 1) throw new Error("The predecessor spend uniqueness index is not present immediately before the target migration");
    },
    measure: async (c) => (await c.query(`SELECT count(*)::int AS rows,coalesce(string_agg(id,',' ORDER BY id),'') AS ids FROM budget_transactions WHERE type='SPEND' AND "purchaseOrderId"='p12-po'`)).rows[0],
    verify: (before, after) => { if (before.rows !== 1 || before.ids !== "p12-spend" || after.rows !== 1 || after.ids !== "p12-spend") throw new Error("Spend dedupe changed a valid pre-existing single spend"); },
  },
  {
    id: "spend-dedupe-index-drift-injection", target: "20260903140000_spend_unique_dedupe",
    setup: async (c) => {
      await insertLegacyBase(c, { org: true });
      const organizationId = (await c.query(`SELECT id FROM organizations WHERE slug='default' LIMIT 1`)).rows[0].id;
      await insertDynamic(c, "department_budgets", { id: "p12-budget", organizationId, department: "Synthetic", year: 2026, periodType: "YEAR", updatedAt: new Date() });
      await insertDynamic(c, "department_budget_lines", { id: "p12-budget-line", budgetId: "p12-budget", category: "Synthetic", amount: "1000" });
      await insertDynamic(c, "purchase_orders", { id: "p12-po", poCode: "P12-PO", rfqId: "p12-rfq", vendorId: "p12-vendor", organizationId, subtotalAmount: "20", totalGstAmount: "0", netPayableAmount: "20", updatedAt: new Date() });
      await insertDynamic(c, "budget_transactions", { id: "p12-spend-old", organizationId, budgetLineId: "p12-budget-line", purchaseOrderId: "p12-po", type: "SPEND", amount: "10", department: "Synthetic", category: "Synthetic", year: 2026, occurredAt: new Date("2026-01-01T00:00:00Z") });
    },
    preTargetDrift: async (c) => {
      // Controlled fault injection only: the exact predecessor chain creates this index.
      await c.query(`DROP INDEX "budget_transactions_po_spend_unique"`);
      const organizationId = (await c.query(`SELECT id FROM organizations WHERE slug='default' LIMIT 1`)).rows[0].id;
      await insertDynamic(c, "budget_transactions", { id: "p12-spend-new", organizationId, budgetLineId: "p12-budget-line", purchaseOrderId: "p12-po", type: "SPEND", amount: "20", department: "Synthetic", category: "Synthetic", year: 2026, occurredAt: new Date("2026-01-02T00:00:00Z") });
    },
    measure: async (c) => (await c.query(`SELECT count(*)::int AS rows,coalesce(string_agg(id,',' ORDER BY id),'') AS ids FROM budget_transactions WHERE type='SPEND' AND "purchaseOrderId"='p12-po'`)).rows[0],
    verify: (before, after) => { if (before.rows !== 2 || after.rows !== 1 || after.ids !== "p12-spend-new") throw new Error("Controlled index-drift dedupe selected unexpected spend history"); },
  },
  {
    id: "quotation-warranty-field-loss", target: "20260615120000_quotation_line_warranty",
    setup: async (c) => {
      await insertLegacyBase(c);
      await insertDynamic(c, "rfq_line_items", { id: "p13-warranty-rfq-line", rfqId: "p12-rfq", lineCode: "P13-W", name: "Synthetic warranty item", description: "Synthetic specification", quantity: "2", uom: "EA" });
      await insertDynamic(c, "quotations", { id: "p13-warranty-quote", quotationCode: "P13-W-Q", rfqId: "p12-rfq", vendorId: "p12-vendor", organizationId: undefined, subtotalAmount: "20.00", grandTotal: "20.00", updatedAt: new Date() });
      await insertDynamic(c, "quotation_lines", { id: "p13-warranty-line", quotationId: "p13-warranty-quote", rfqLineItemId: "p13-warranty-rfq-line", quantity: "2", unitPrice: "10", lineTotal: "20", deliveryDays: 7 });
    },
    measure: async (c) => {
      const hasDeliveryDays = (await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='quotation_lines' AND column_name='deliveryDays'`)).rows[0].n > 0;
      const row = hasDeliveryDays ? (await c.query(`SELECT id,"deliveryDays" FROM quotation_lines WHERE id='p13-warranty-line'`)).rows[0] : (await c.query(`SELECT id,NULL::int AS "deliveryDays" FROM quotation_lines WHERE id='p13-warranty-line'`)).rows[0];
      const newColumns = (await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND ((table_name='quotation_lines' AND column_name IN ('warrantyMonths','brandOffered')) OR (table_name='quotations' AND column_name='quoteValidUntil'))`)).rows[0].n;
      return { hasDeliveryDays, row: row ?? null, newColumns };
    },
    verify: (before, after) => { if (!before.hasDeliveryDays || before.row?.deliveryDays !== 7 || before.newColumns !== 0 || after.hasDeliveryDays || after.row?.id !== "p13-warranty-line" || after.row.deliveryDays !== null || after.newColumns !== 3) throw new Error("Quotation warranty migration changed the fixture row unexpectedly or did not remove/add expected columns"); },
  },
  {
    id: "viewer-permission-and-account-status", target: "20260616130000_deactivate_viewer_buyers",
    setup: async (c) => {
      for (const [id, email, permission, active] of [
        ["p13-viewer-generic", "viewer-generic@example.invalid", "VIEWER", true],
        ["p13-viewer-hardcoded", "viewer@bidmi.local", "VIEWER", true],
        ["p13-staff-control", "staff-control@example.invalid", "PROCUREMENT_STAFF", true],
      ]) await insertDynamic(c, "users", { id, email, name: "Synthetic migration fixture", passwordHash: "not-a-credential", role: "BUYER", buyerPermission: permission, isActive: active, updatedAt: new Date() });
    },
    measure: async (c) => (await c.query(`SELECT id,"buyerPermission"::text AS permission,"isActive" AS active FROM users WHERE id IN ('p13-viewer-generic','p13-viewer-hardcoded','p13-staff-control') ORDER BY id`)).rows,
    verify: (before, after) => { if (before.map((x) => x.permission).join() !== "PROCUREMENT_STAFF,VIEWER,VIEWER" || after.length !== 3 || after.some((x) => x.permission !== "PROCUREMENT_STAFF") || after.find((x) => x.id === "p13-viewer-hardcoded")?.active !== false || after.find((x) => x.id === "p13-viewer-generic")?.active !== true) throw new Error("Viewer update/deactivation did not match expected synthetic cohort changes"); },
  },
  {
    id: "po-document-visibility-backfill", target: "20260815030000_po_document_vendor_pack",
    setup: async (c) => {
      await insertLegacyBase(c);
      await insertSyntheticPo(c, { id: "p13-doc-po", rfqId: "p12-rfq" });
      const types = ["Generated PO", "Original PO", "PO Copy", "Annexure", "Signed PO", "Delivery Challan", "Invoice", "Internal Note"];
      for (const [index, documentType] of types.entries()) await insertDynamic(c, "purchase_order_documents", { id: `p13-doc-${index}`, purchaseOrderId: "p13-doc-po", documentType, displayName: `Synthetic ${documentType}`, fileUrl: `/synthetic/${index}`, sendToVendor: false });
    },
    measure: async (c) => { const exists = (await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='purchase_order_documents' AND column_name='sendToVendor'`)).rows[0].n > 0; return exists ? (await c.query(`SELECT "documentType", "sendToVendor" AS visible FROM purchase_order_documents WHERE "purchaseOrderId"='p13-doc-po' ORDER BY "documentType"`)).rows : (await c.query(`SELECT "documentType",NULL::boolean AS visible FROM purchase_order_documents WHERE "purchaseOrderId"='p13-doc-po' ORDER BY "documentType"`)).rows; },
    verify: (before, after) => { const selected = new Set(["Generated PO", "Original PO", "PO Copy", "Annexure", "Signed PO", "Delivery Challan", "Invoice"]); if (before.length !== 8 || before.some((x) => x.visible !== null) || after.length !== 8 || after.some((x) => x.visible !== selected.has(x.documentType))) throw new Error("PO document visibility backfill did not match exact type list"); },
  },
  {
    id: "po-line-snapshot-and-active-uniqueness", target: "20260815140000_po_line_description_active_unique",
    setup: async (c) => {
      await insertLegacyBase(c);
      await insertDynamic(c, "rfq_line_items", { id: "p13-po-rfq-line", rfqId: "p12-rfq", lineCode: "P13-L1", name: "Synthetic item", description: "Snapshot at migration", quantity: "1", uom: "EA" });
      await insertSyntheticPo(c, { id: "p13-root", rfqId: "p12-rfq", status: "ISSUED" });
      await insertSyntheticPo(c, { id: "p13-cancelled-root", rfqId: "p12-rfq", status: "CANCELLED" });
      await insertSyntheticPo(c, { id: "p13-revision", rfqId: "p12-rfq", parentPoId: "p13-root", status: "PENDING_APPROVAL" });
      await insertDynamic(c, "purchase_order_lines", { id: "p13-po-line", purchaseOrderId: "p13-root", rfqLineItemId: "p13-po-rfq-line", itemName: "Synthetic item", quantity: "1", uom: "EA", unitPrice: "10", lineTotal: "10" });
      await insertDynamic(c, "purchase_order_lines", { id: "p13-po-line-no-source", purchaseOrderId: "p13-root", rfqLineItemId: null, itemName: "No source item", quantity: "1", uom: "EA", unitPrice: "5", lineTotal: "5" });
    },
    measure: async (c) => {
      const descExists = (await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='purchase_order_lines' AND column_name='itemDescription'`)).rows[0].n > 0;
      const lines = descExists ? (await c.query(`SELECT id,"itemDescription" FROM purchase_order_lines WHERE id LIKE 'p13-po-line%' ORDER BY id`)).rows : (await c.query(`SELECT id,NULL::text AS "itemDescription" FROM purchase_order_lines WHERE id LIKE 'p13-po-line%' ORDER BY id`)).rows;
      const indexes = (await c.query(`SELECT indexname FROM pg_indexes WHERE schemaname='public' AND indexname IN ('purchase_orders_one_active_live_root_per_rfq','purchase_orders_one_open_revision_per_parent') ORDER BY indexname`)).rows.map((x) => x.indexname);
      return { descriptionColumn: descExists, lines, indexes };
    },
    verify: (before, after) => { if (before.descriptionColumn || before.indexes.length !== 0 || after.lines.find((x) => x.id === "p13-po-line")?.itemDescription !== "Snapshot at migration" || after.lines.find((x) => x.id === "p13-po-line-no-source")?.itemDescription !== null || after.indexes.length !== 2) throw new Error("PO description backfill or active root/revision indexes do not match the synthetic fixture"); },
  },
  {
    id: "cuid-to-uuid-reference-graph", target: "20260827140000_cuid_to_uuid",
    setup: async (c) => {
      const org = await defaultOrgId(c);
      await insertDynamic(c, "users", { id: "p13-cuid-user", email: "p13-cuid-user@example.invalid", name: "Synthetic CUID user", passwordHash: "not-a-credential", role: "BUYER", organizationId: org, updatedAt: new Date() });
      await insertDynamic(c, "vendors", { id: "p13-cuid-vendor", vendorCode: "P13-CUID-V", tradingName: "Synthetic CUID vendor", legalName: "Synthetic CUID vendor", supplyCategory: "Synthetic", primaryEmail: "p13-cuid-vendor@example.invalid", organizationId: org, updatedAt: new Date() });
      await insertDynamic(c, "rfqs", { id: "p13-cuid-rfq", rfqCode: "P13-CUID-RFQ", title: "CUID graph", category: "Synthetic", requestingDept: "Test", createdById: "p13-cuid-user", organizationId: org, updatedAt: new Date() });
      await insertDynamic(c, "audit_logs", { id: "p13-cuid-audit", organizationId: org, entityType: "Rfq", entityId: "p13-cuid-rfq", action: "SYNTHETIC", performedByUserId: "p13-cuid-user", rfqId: "p13-cuid-rfq", vendorId: "p13-cuid-vendor" });
    },
    measure: async (c) => {
      const rows = (await c.query(`SELECT (SELECT id FROM users WHERE email='p13-cuid-user@example.invalid') AS user_id,(SELECT id FROM vendors WHERE "primaryEmail"='p13-cuid-vendor@example.invalid') AS vendor_id,(SELECT id FROM rfqs WHERE "rfqCode"='P13-CUID-RFQ') AS rfq_id,(SELECT "entityId" FROM audit_logs WHERE action='SYNTHETIC') AS audit_entity,(SELECT "rfqId" FROM audit_logs WHERE action='SYNTHETIC') AS audit_rfq`)).rows[0];
      return rows;
    },
    verify: (before, after) => { const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i; if (![before.user_id, before.vendor_id, before.rfq_id].every((x) => typeof x === "string" && !uuid.test(x)) || ![after.user_id, after.vendor_id, after.rfq_id, after.audit_entity, after.audit_rfq].every((x) => uuid.test(x)) || after.audit_entity !== after.rfq_id || after.audit_rfq !== after.rfq_id) throw new Error("CUID remap did not preserve the tested FK/audit reference graph"); },
  },
  {
    id: "audit-entity-uuid-normalization", target: "20260827141000_audit_entity_uuid_sync",
    setup: async (c) => {
      await insertLegacyBase(c, { org: true });
      const org = await defaultOrgId(c);
      const rfq = (await c.query(`SELECT id FROM rfqs LIMIT 1`)).rows[0]?.id;
      if (!rfq) throw new Error("No synthetic RFQ exists for audit normalization fixture");
      await insertDynamic(c, "audit_logs", { id: randomUUID(), organizationId: org, entityType: "BidRanking", entityId: "stale-ranking-ref", action: "P13-BIDRANK", rfqId: rfq });
      await insertDynamic(c, "audit_logs", { id: randomUUID(), organizationId: org, entityType: "PlatformConfig", entityId: "1", action: "P13-PLATFORMCONFIG" });
      await insertDynamic(c, "audit_logs", { id: randomUUID(), organizationId: org, entityType: "Clarification", entityId: "legacy-clarification", action: "P13-CLARIFICATION" });
    },
    measure: async (c) => (await c.query(`SELECT action,"entityType","entityId","rfqId","organizationId" FROM audit_logs WHERE action LIKE 'P13-%' ORDER BY action`)).rows,
    verify: (before, after) => { if (before.length !== 3 || after.length !== 3 || after.find((x) => x.action === "P13-BIDRANK")?.entityId !== after.find((x) => x.action === "P13-BIDRANK")?.rfqId || after.find((x) => x.action === "P13-PLATFORMCONFIG")?.entityType !== "Organization" || after.find((x) => x.action === "P13-PLATFORMCONFIG")?.entityId !== after.find((x) => x.action === "P13-PLATFORMCONFIG")?.organizationId || after.find((x) => x.action === "P13-CLARIFICATION")?.entityType !== "Clarification(legacy)") throw new Error("Audit entity migration did not apply the expected stable remaps"); },
  },
  {
    id: "active-timer-expiry-derivation", target: "20260902120000_bidding_timer_expires_at",
    setup: async (c) => {
      await insertLegacyBase(c, { org: true });
      await c.query(`UPDATE rfqs SET "submissionDeadline"='2026-09-03T00:00:00Z' WHERE id='p12-rfq'`);
      await insertDynamic(c, "bidding_timers", { id: "p13-active-timer", rfqId: "p12-rfq", startedAt: new Date("2026-09-01T00:00:00Z"), durationValue: 72, durationUnit: "HOURS", status: "ACTIVE" });
      await insertDynamic(c, "rfqs", { id: "p13-paused-rfq", rfqCode: "P13-PAUSED", title: "Paused timer test", category: "Synthetic", requestingDept: "Test", createdById: "p12-user", organizationId: await defaultOrgId(c), submissionDeadline: new Date("2026-09-05T00:00:00Z"), updatedAt: new Date() });
      await insertDynamic(c, "bidding_timers", { id: "p13-paused-timer", rfqId: "p13-paused-rfq", startedAt: new Date("2026-09-01T00:00:00Z"), durationValue: 72, durationUnit: "HOURS", status: "PAUSED" });
    },
    measure: async (c) => {
      const hasExpiry = (await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='bidding_timers' AND column_name='expiresAt'`)).rows[0].n > 0;
      return hasExpiry ? (await c.query(`SELECT id,to_char("expiresAt", 'YYYY-MM-DD HH24:MI:SS.MS') AS "expiresAt" FROM bidding_timers WHERE id LIKE 'p13-%' ORDER BY id`)).rows : (await c.query(`SELECT id,NULL::text AS "expiresAt" FROM bidding_timers WHERE id LIKE 'p13-%' ORDER BY id`)).rows;
    },
    verify: (before, after) => { if (before.some((x) => x.expiresAt !== null) || after.find((x) => x.id === "p13-active-timer")?.expiresAt !== "2026-09-03 00:00:00.000" || after.find((x) => x.id === "p13-paused-timer")?.expiresAt !== null) throw new Error("Timer expiry backfill did not clamp active timers or preserve paused null expiry"); },
  },
  {
    id: "purchase-order-orphan-actors-and-spend-index", target: "20260903120000_po_submitter_fks_spend_unique",
    setup: async (c) => {
      await insertLegacyBase(c, { org: true });
      await insertSyntheticPo(c, { id: "p13-actor-po", rfqId: "p12-rfq", submittedByUserId: "p12-user", approvedByUserId: "p13-missing-approver" });
      await insertDynamic(c, "department_budgets", { id: "p13-budget", organizationId: await defaultOrgId(c), department: "Synthetic", year: 2026, periodType: "YEAR", updatedAt: new Date() });
      await insertDynamic(c, "department_budget_lines", { id: "p13-budget-line", budgetId: "p13-budget", category: "Synthetic", amount: "200" });
      await insertDynamic(c, "budget_transactions", { id: "p13-spend", organizationId: await defaultOrgId(c), budgetLineId: "p13-budget-line", purchaseOrderId: "p13-actor-po", type: "SPEND", amount: "118", department: "Synthetic", category: "Synthetic", year: 2026 });
    },
    measure: async (c) => {
      const po = (await c.query(`SELECT "submittedByUserId","approvedByUserId" FROM purchase_orders WHERE id='p13-actor-po'`)).rows[0];
      const index = (await c.query(`SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='budget_transactions_po_spend_unique'`)).rows[0]?.indexdef ?? null;
      return { po, index };
    },
    verify: (before, after) => { if (before.po?.approvedByUserId !== "p13-missing-approver" || before.index !== null || after.po?.submittedByUserId !== "p12-user" || after.po?.approvedByUserId !== null || !/WHERE\s*\(*\s*type\s*=\s*'SPEND'::/i.test(after.index ?? "")) throw new Error("PO actor cleanup or partial SPEND unique index did not match expected behavior"); },
  },
  {
    id: "vendor-primary-category-array-backfill", target: "20260907120000_vendor_supply_categories",
    setup: async (c) => { await insertLegacyBase(c, { org: true }); await insertDynamic(c, "vendors", { id: "p13-vendor-category", vendorCode: "P13-CAT", tradingName: "Synthetic category vendor", legalName: "Synthetic category vendor", primaryEmail: "p13-category@example.invalid", supplyCategory: "Electrical", organizationId: await defaultOrgId(c), updatedAt: new Date() }); },
    measure: async (c) => { const exists = (await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='vendors' AND column_name='supplyCategories'`)).rows[0].n > 0; return exists ? (await c.query(`SELECT "supplyCategory","supplyCategories" FROM vendors WHERE id='p13-vendor-category'`)).rows[0] : (await c.query(`SELECT "supplyCategory",NULL::text[] AS "supplyCategories" FROM vendors WHERE id='p13-vendor-category'`)).rows[0]; },
    verify: (before, after) => { if (!before || before.supplyCategories !== null || before.supplyCategory !== "Electrical" || after.supplyCategory !== "Electrical" || after.supplyCategories?.join() !== "Electrical") throw new Error("Vendor primary category was not backfilled into the new array"); },
  },
  {
    id: "vendor-category-array-contract", target: "20260907123000_drop_vendor_supply_category",
    setup: async (c) => { await insertLegacyBase(c, { org: true }); await insertDynamic(c, "vendors", { id: "p13-vendor-contract", vendorCode: "P13-CONT", tradingName: "Synthetic category contract", legalName: "Synthetic category contract", primaryEmail: "p13-contract@example.invalid", supplyCategory: "Electrical", supplyCategories: ["Existing"], organizationId: await defaultOrgId(c), updatedAt: new Date() }); },
    measure: async (c) => { const cols = await c.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='vendors' AND column_name IN ('supplyCategory','supplyCategories') ORDER BY column_name`); const row = await c.query(`SELECT id,"supplyCategories" FROM vendors WHERE id='p13-vendor-contract'`); return { columns: cols.rows.map((x) => x.column_name), row: row.rows[0] ?? null, gin: (await c.query(`SELECT indexdef FROM pg_indexes WHERE schemaname='public' AND indexname='vendors_supplyCategories_gin_idx'`)).rows[0]?.indexdef ?? null }; },
    verify: (before, after) => { if (!before.columns.includes("supplyCategory") || before.row?.supplyCategories?.join() !== "Existing" || after.columns.includes("supplyCategory") || !after.columns.includes("supplyCategories") || after.row?.supplyCategories?.join() !== "Electrical,Existing" || !after.gin?.includes("USING gin")) throw new Error("Vendor scalar-to-array contract lost or misordered the primary category"); },
  },
  {
    id: "actor-user-orphan-nulling", target: "20260907140000_actor_user_fks",
    setup: async (c) => {
      await insertLegacyBase(c, { org: true });
      await insertDynamic(c, "rfq_attachments", { id: "p13-actor-rfq-attachment", rfqId: "p12-rfq", documentType: "SYNTHETIC", displayName: "Synthetic attachment", fileUrl: "/synthetic/rfq", uploadedById: "p13-missing-user" });
      await insertDynamic(c, "quotations", { id: "p13-actor-quote", quotationCode: "P13-ACTOR-Q", rfqId: "p12-rfq", vendorId: "p12-vendor", organizationId: await defaultOrgId(c), updatedAt: new Date() });
      await insertDynamic(c, "quotation_documents", { id: "p13-actor-quote-doc", quotationId: "p13-actor-quote", documentType: "SYNTHETIC", displayName: "Synthetic quotation attachment", fileUrl: "/synthetic/quote", uploadedByUserId: "p13-missing-user" });
      await insertSyntheticPo(c, { id: "p13-actor-doc-po", rfqId: "p12-rfq" });
      await insertDynamic(c, "purchase_order_documents", { id: "p13-actor-po-doc", purchaseOrderId: "p13-actor-doc-po", documentType: "SYNTHETIC", displayName: "Synthetic PO attachment", fileUrl: "/synthetic/po", uploadedByUserId: "p13-missing-user" });
      await insertDynamic(c, "department_budgets", { id: "p13-actor-budget", organizationId: await defaultOrgId(c), department: "Synthetic", year: 2026, periodType: "YEAR", createdById: "p13-missing-user", updatedAt: new Date() });
      await insertDynamic(c, "price_revisions", { id: "p13-actor-revision", rfqId: "p12-rfq", vendorId: "p12-vendor", requestedById: "p13-missing-user" });
    },
    measure: async (c) => {
      const specs = [["rfq_attachments", "uploadedById", "p13-actor-rfq-attachment"], ["quotation_documents", "uploadedByUserId", "p13-actor-quote-doc"], ["purchase_order_documents", "uploadedByUserId", "p13-actor-po-doc"], ["department_budgets", "createdById", "p13-actor-budget"], ["price_revisions", "requestedById", "p13-actor-revision"]];
      const refs = {};
      for (const [table, column, id] of specs) refs[table] = (await c.query(`SELECT "${column}" AS actor FROM "${table}" WHERE id=$1`, [id])).rows[0]?.actor ?? null;
      const fkCount = (await c.query(`SELECT count(*)::int AS n FROM pg_constraint WHERE contype='f' AND convalidated AND conname IN ('rfq_attachments_uploadedById_fkey','quotation_documents_uploadedByUserId_fkey','purchase_order_documents_uploadedByUserId_fkey','department_budgets_createdById_fkey','price_revisions_requestedById_fkey')`)).rows[0].n;
      return { refs, fkCount };
    },
    verify: (before, after) => { if (Object.values(before.refs).some((x) => x !== "p13-missing-user") || before.fkCount !== 0 || Object.values(after.refs).some((x) => x !== null) || after.fkCount !== 5) throw new Error("Actor FK migration did not null all orphan actor references and install validated FKs"); },
  },
  {
    id: "procurement-tier-snapshot-legacy-populations", target: "20261016190000_iravya_offer_tier_snapshot",
    setup: async (c) => {
      const org = await defaultOrgId(c);
      const planId = (await c.query(`SELECT id FROM plans WHERE code='BUSINESS' LIMIT 1`)).rows[0]?.id;
      const tiers = [["TRIAL", "TRIAL"], ["SILVER", "SILVER"], ["GOLD", "GOLD"], ["PLATINUM", "PLATINUM"]];
      for (const [tier, suffix] of tiers) {
        const orgId = tier === "GOLD" ? org : `${tier === "TRIAL" ? "00000000-0000-7000-8000-000000000101" : tier === "SILVER" ? "00000000-0000-7000-8000-000000000102" : "00000000-0000-7000-8000-000000000103"}`;
        if (orgId !== org) await insertDynamic(c, "organizations", { id: orgId, name: `Synthetic ${tier}`, slug: `p13-${tier.toLowerCase()}`, planId, updatedAt: new Date() });
        const userId = `00000000-0000-7000-8000-0000000002${tier === "TRIAL" ? "01" : tier === "SILVER" ? "02" : tier === "GOLD" ? "03" : "04"}`;
        await insertDynamic(c, "users", { id: userId, email: `p13-${tier.toLowerCase()}@example.invalid`, name: `Synthetic ${tier}`, passwordHash: "not-a-credential", role: "BUYER", organizationId: orgId, updatedAt: new Date() });
        await insertDynamic(c, "iravya_procurement_subscriptions", { id: randomUUID(), organizationId: orgId, tier, status: "ACTIVE", updatedAt: new Date() });
        await insertDynamic(c, "iravya_service_requests", { id: randomUUID(), requestCode: `P13-${suffix}`, organizationId: orgId, title: `Synthetic ${tier} request`, industry: "Synthetic", department: "Test", deliveryLocation: "Synthetic", requesterId: userId, status: "APPROVED", updatedAt: new Date() });
      }
    },
    measure: async (c) => {
      const hasSnapshot = (await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='iravya_service_requests' AND column_name='availableOfferTiers'`)).rows[0].n > 0;
      const rows = hasSnapshot ? (await c.query(`SELECT "organizationId","availableOfferTiers"::text AS tiers FROM iravya_service_requests WHERE "requestCode" LIKE 'P13-%' ORDER BY "requestCode"`)).rows : [];
      return { hasSnapshot, rows };
    },
    verify: (before, after) => { if (before.hasSnapshot || before.rows.length !== 0 || after.rows.length !== 4 || after.rows.some((x) => !x.tiers.includes("L1")) || after.rows.find((x) => x.organizationId === "00000000-0000-7000-8000-000000000103")?.tiers !== "{L1,L2,L3}" || after.rows.find((x) => x.organizationId === "00000000-0000-7000-8000-000000000102")?.tiers !== "{L1}") throw new Error("Procurement tier snapshot did not preserve the expected legacy tier-to-offer mapping"); },
  },
  {
    id: "preexisting-offer-attachment-publication", target: "20261018120000_iravya_offer_attachment_publish_state",
    setup: async (c) => {
      await insertLegacyBase(c, { org: true });
      const org = await defaultOrgId(c);
      await insertDynamic(c, "iravya_service_requests", { id: "p13-publish-request", requestCode: "P13-PUB", organizationId: org, title: "Synthetic publication fixture", industry: "Synthetic", department: "Test", deliveryLocation: "Synthetic", requesterId: "p12-user", status: "APPROVED", updatedAt: new Date() });
      await insertDynamic(c, "iravya_service_offer_attachments", { id: "p13-existing-attachment", request_id: "p13-publish-request", tier: "L1", display_name: "Synthetic file", stored_path: "synthetic/p13.txt", mime_type: "text/plain", file_size_bytes: 20 });
    },
    measure: async (c) => { const exists = (await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='iravya_service_offer_attachments' AND column_name='published_at'`)).rows[0].n > 0; return exists ? (await c.query(`SELECT id,published_at FROM iravya_service_offer_attachments WHERE id='p13-existing-attachment'`)).rows[0] : (await c.query(`SELECT id,NULL::timestamptz AS published_at FROM iravya_service_offer_attachments WHERE id='p13-existing-attachment'`)).rows[0]; },
    verify: (before, after) => { if (!before || before.published_at !== null || after?.id !== "p13-existing-attachment" || !after.published_at) throw new Error("Existing offer attachment was not preserved and published by migration"); },
  },
  {
    id: "platform-rfq-list-default-and-preservation", target: "20260814140000_platform_rfq_lists",
    setup: async (c) => {
      await insertDynamic(c, "platform_config", { id: 1, companyName: "Synthetic empty lists", rfqCategories: [], departments: [], updatedAt: new Date() });
      await insertDynamic(c, "platform_config", { id: 2, companyName: "Synthetic existing lists", rfqCategories: ["Preserved category"], departments: ["Preserved department"], updatedAt: new Date() });
    },
    preTargetDrift: async (c) => {
      await c.query(`ALTER TABLE platform_config ADD COLUMN "rfqCategories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]`);
      await c.query(`ALTER TABLE platform_config ADD COLUMN departments TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[]`);
      await c.query(`UPDATE platform_config SET "rfqCategories"=ARRAY['Preserved category'],departments=ARRAY['Preserved department'] WHERE id=2`);
    },
    measure: async (c) => { const cols = await c.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='platform_config' AND column_name IN ('rfqCategories','departments')`); const rows = cols.rows.length === 2 ? (await c.query(`SELECT id,"rfqCategories","departments" FROM platform_config ORDER BY id`)).rows : []; return { columns: cols.rows.map((x) => x.column_name), rows }; },
    verify: (before, after) => { const empty = after.rows.find((x) => x.id === 1); const existing = after.rows.find((x) => x.id === 2); if (before.columns.length !== 2 || before.rows.find((x) => x.id === 1)?.rfqCategories?.length !== 0 || before.rows.find((x) => x.id === 2)?.rfqCategories?.join() !== "Preserved category" || after.columns.length !== 2 || empty?.rfqCategories?.length === 0 || empty?.departments?.length === 0 || existing?.rfqCategories?.join() !== "Preserved category" || existing?.departments?.join() !== "Preserved department") throw new Error("RFQ category/department defaults or non-empty values were not handled as expected"); },
  },
  {
    id: "platform-department-category-default-and-preservation", target: "20260814170000_department_categories",
    setup: async (c) => {
      await insertDynamic(c, "platform_config", { id: 1, companyName: "Synthetic empty categories", rfqCategories: [], departmentCategories: {}, updatedAt: new Date() });
      await insertDynamic(c, "platform_config", { id: 2, companyName: "Synthetic configured categories", rfqCategories: ["Custom"], departmentCategories: { Custom: ["Retained"] }, updatedAt: new Date() });
    },
    preTargetDrift: async (c) => {
      await c.query(`ALTER TABLE platform_config ADD COLUMN "departmentCategories" JSONB NOT NULL DEFAULT '{}'::jsonb`);
      await c.query(`UPDATE platform_config SET "departmentCategories"='{"Custom":["Retained"]}'::jsonb WHERE id=2`);
    },
    measure: async (c) => (await c.query(`SELECT id,"rfqCategories","departmentCategories" FROM platform_config ORDER BY id`)).rows,
    verify: (before, after) => { const defaults = after.find((x) => x.id === 1); const custom = after.find((x) => x.id === 2); if (before.length !== 2 || !defaults?.departmentCategories?.IT?.includes("IT Hardware") || defaults?.rfqCategories?.length === 0 || custom?.departmentCategories?.Custom?.join() !== "Retained" || custom?.rfqCategories?.join() !== "Custom") throw new Error("Department category defaults overwrote or failed to populate synthetic settings"); },
  },
  {
    id: "legacy-procurement-preservation", target: "20261019130000_bidmi_owned_procurement",
    setup: async (c) => {
      await insertLegacyBase(c, { org: true });
      const org = await defaultOrgId(c);
      await insertDynamic(c, "iravya_procurement_subscriptions", { id: "p13-legacy-subscription", organizationId: org, tier: "TRIAL", status: "ACTIVE", sync_version: 7, updatedAt: new Date() });
      const requestSpecs = [
        ["p13-legacy-with-offer", "SENT_TO_RIPL", 3],
        ["p13-legacy-no-offer", "SENT_TO_RIPL", 4],
        ["p13-legacy-failed", "DELIVERY_FAILED", 5],
      ];
      for (const [id, status, attempts] of requestSpecs) {
        await insertDynamic(c, "iravya_service_requests", { id, requestCode: `P13-${id}`, organizationId: org, title: "Synthetic legacy request", industry: "Synthetic", department: "Test", deliveryLocation: "Synthetic", requesterId: "p12-user", status, riplRequestId: `synthetic-${id}`, deliveryAttempts: attempts, lastDeliveryError: "Synthetic error", sentToRiplAt: new Date("2026-01-01T00:00:00Z"), updatedAt: new Date() });
      }
      await insertDynamic(c, "iravya_service_offers", { id: "p13-legacy-offer", requestId: "p13-legacy-with-offer", tier: "L1", price: "10.00", serviceDetails: "Synthetic details", followUpDetails: "Synthetic follow-up" });
      await insertDynamic(c, "iravya_procurement_webhook_events", { idempotency_key: "p13-legacy-webhook-key" });
      await insertDynamic(c, "iravya_procurement_sync_outbox", { id: "p13-legacy-outbox", organization_id: org, subscription_version: 7, batch_number: 0, payload: { synthetic: true }, status: "PENDING" });
    },
    measure: async (c) => {
      const subscription = (await c.query(`SELECT id,status::text AS status,tier::text AS tier${(await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='iravya_procurement_subscriptions' AND column_name='sync_version'`)).rows[0].n ? ',sync_version' : ',NULL::int AS sync_version'} FROM iravya_procurement_subscriptions WHERE id='p13-legacy-subscription'`)).rows[0] ?? null;
      const hasMetadata = (await c.query(`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='iravya_service_requests' AND column_name IN ('riplRequestId','deliveryAttempts','lastDeliveryError','sentToRiplAt')`)).rows[0].n === 4;
      const requests = (await c.query(`SELECT id,status::text AS status,${hasMetadata ? '"riplRequestId" AS callback,"deliveryAttempts" AS attempts,"lastDeliveryError" AS error,"sentToRiplAt" AS sent' : 'NULL::text AS callback,NULL::int AS attempts,NULL::text AS error,NULL::timestamp AS sent'} FROM iravya_service_requests WHERE id LIKE 'p13-legacy-%' ORDER BY id`)).rows;
      const offer = (await c.query(`SELECT id FROM iravya_service_offers WHERE id='p13-legacy-offer'`)).rows[0] ?? null;
      const webhookTable = (await c.query(`SELECT to_regclass('public.iravya_procurement_webhook_events') IS NOT NULL AS exists`)).rows[0].exists;
      const outboxTable = (await c.query(`SELECT to_regclass('public.iravya_procurement_sync_outbox') IS NOT NULL AS exists`)).rows[0].exists;
      const webhookRows = webhookTable ? (await c.query(`SELECT count(*)::int AS n FROM iravya_procurement_webhook_events`)).rows[0].n : 0;
      const outboxRows = outboxTable ? (await c.query(`SELECT count(*)::int AS n FROM iravya_procurement_sync_outbox`)).rows[0].n : 0;
      return { subscription, hasMetadata, requests, offer, webhookTable, outboxTable, webhookRows, outboxRows };
    },
    verify: (before, after) => {
      const req = (id) => after.requests.find((row) => row.id === id);
      if (before.subscription?.status !== "ACTIVE" || before.subscription?.tier !== "TRIAL" || before.subscription?.sync_version !== 7 || before.requests.length !== 3 || before.requests.some((row) => !row.callback || row.attempts == null || !row.error || !row.sent) || !before.offer || before.webhookRows !== 1 || before.outboxRows !== 1) throw new Error("Procurement legacy fixture did not fully represent the pre-migration state");
      if (after.subscription?.status !== "ACTIVE" || after.subscription?.tier !== "TRIAL" || after.subscription?.sync_version !== null || after.requests.length !== 3 || req("p13-legacy-with-offer")?.status !== "RESPONSE_RECEIVED" || req("p13-legacy-no-offer")?.status !== "APPROVED" || req("p13-legacy-failed")?.status !== "APPROVED" || after.requests.some((row) => row.callback !== null || row.attempts !== null || row.error !== null || row.sent !== null) || !after.offer || after.webhookTable || after.outboxTable || after.webhookRows !== 0 || after.outboxRows !== 0) throw new Error("Procurement legacy preservation / integration metadata removal behavior differed from the reviewed migration");
    },
  },
  {
    id: "independent-trial-catalog-upgrade", target: "20261111090000_independent_trial_catalog",
    checkIntegrity: async (c, phase) => {
      const unvalidated = (await c.query(`SELECT conname FROM pg_constraint WHERE contype IN ('f','c') AND NOT convalidated ORDER BY conname`)).rows.map((row) => row.conname);
      if (unvalidated.length !== 1 || unvalidated[0] !== "billing_invoices_issued_document_check") throw new Error(`${phase} has unexpected unvalidated constraints: ${unvalidated.join(",")}`);
      const catalogExists = (await c.query(`SELECT to_regclass('public.trial_catalog_entries') IS NOT NULL AS exists`)).rows[0].exists;
      if (phase.includes("post-migration") && !catalogExists) throw new Error("Trial catalog table was not added");
      if (phase.includes("pre-migration") && catalogExists) throw new Error("Trial catalog unexpectedly existed before the upgrade");
      if (catalogExists) {
        const trialConstraints = await c.query(`SELECT conname FROM pg_constraint WHERE conrelid IN ('trial_catalog_entries'::regclass,'organization_subscriptions'::regclass) AND conname IN ('trial_catalog_entries_valid_terms_check','organization_subscriptions_trial_paid_shape_check','trial_catalog_entries_planId_fkey','organization_subscriptions_trial_catalog_fkey') AND NOT convalidated`);
        if (trialConstraints.rowCount) throw new Error("New trial-catalog constraints are not validated");
      }
      return true;
    },
    setup: async (c) => {
      const now = new Date();
      await insertDynamic(c, "plans", { id: "p13_trial_basic_plan", code: "P13_TRIAL_BASIC", name: "Synthetic Basic", createdAt: now, updatedAt: now });
      await insertDynamic(c, "organizations", { id: "p13_trial_org", name: "Synthetic Billing Organization", slug: "p13-trial-catalog-org", planId: "p13_trial_basic_plan", status: "ACTIVE", billingEnforced: true, createdAt: now, updatedAt: now });
      await insertDynamic(c, "billing_customers", { id: "p13_trial_customer", organizationId: "p13_trial_org", contactEmail: "trial-catalog@example.invalid", createdAt: now, updatedAt: now });
      await insertDynamic(c, "plan_prices", { id: "p13_trial_price", planId: "p13_trial_basic_plan", version: 1, interval: "MONTH", currency: "INR", amountMinor: 1180000, isApproved: true, razorpayPlanId: "plan_p13_synthetic", effectiveFrom: new Date(now.getTime() - 60_000), createdAt: now, updatedAt: now });
      await insertDynamic(c, "organization_subscriptions", { id: "p13_trial_paid_subscription", organizationId: "p13_trial_org", billingCustomerId: "p13_trial_customer", planPriceId: "p13_trial_price", idempotencyKey: "p13-trial-catalog-preservation", status: "ACTIVE", version: 1, createdAt: now, updatedAt: now });
    },
    measure: async (c) => {
      const hasTrialLink = (await c.query(`SELECT count(*)::int AS count FROM information_schema.columns WHERE table_schema='public' AND table_name='organization_subscriptions' AND column_name='trialCatalogEntryId'`)).rows[0].count > 0;
      const subscription = (await c.query(`SELECT id,"organizationId","billingCustomerId","planPriceId",${hasTrialLink ? '"trialCatalogEntryId"' : 'NULL::text AS "trialCatalogEntryId"'},status::text AS status,"idempotencyKey" FROM organization_subscriptions WHERE id='p13_trial_paid_subscription'`)).rows[0] ?? null;
      const price = (await c.query(`SELECT id,"planId",version,interval::text AS interval,currency,"amountMinor","razorpayPlanId","isApproved" FROM plan_prices WHERE id='p13_trial_price'`)).rows[0] ?? null;
      const catalogExists = (await c.query(`SELECT to_regclass('public.trial_catalog_entries') IS NOT NULL AS exists`)).rows[0].exists;
      let catalogRows = 0;
      let immutableUpdateRejected = false;
      let immutableDeleteRejected = false;
      if (catalogExists) {
        const alreadySeeded = (await c.query(`SELECT count(*)::int AS count FROM trial_catalog_entries WHERE id='p13_trial_catalog_entry'`)).rows[0].count;
        if (!alreadySeeded) await c.query(`INSERT INTO trial_catalog_entries (id,code,version,"planId","durationDays","perOrganizationLimit","paymentMethodRequired","postExpiryBehavior","policyVersion","trialDecisionRef","entitlementDecisionRef","catalogDecisionRef","decouplingDecisionRef","effectiveFrom",enabled) VALUES ('p13_trial_catalog_entry','BASIC_FREE_TRIAL',1,'p13_trial_basic_plan',30,1,false,'SUSPEND','synthetic-v1','synthetic-trial','synthetic-entitlement','synthetic-catalog','synthetic-decoupling',now(),true)`);
        try { await c.query(`UPDATE trial_catalog_entries SET enabled=false WHERE id='p13_trial_catalog_entry'`); } catch { immutableUpdateRejected = true; }
        try { await c.query(`DELETE FROM trial_catalog_entries WHERE id='p13_trial_catalog_entry'`); } catch { immutableDeleteRejected = true; }
        catalogRows = (await c.query(`SELECT count(*)::int AS count FROM trial_catalog_entries`)).rows[0].count;
      }
      return { subscription, price, catalogExists, catalogRows, immutableUpdateRejected, immutableDeleteRejected };
    },
    verify: (before, after) => {
      if (!before.subscription || !before.price || before.catalogExists || before.catalogRows !== 0) throw new Error("Pre-upgrade paid billing fixture was not established");
      if (JSON.stringify(before.subscription) !== JSON.stringify(after.subscription) || JSON.stringify(before.price) !== JSON.stringify(after.price) || !after.catalogExists || after.catalogRows !== 1 || !after.immutableUpdateRejected || !after.immutableDeleteRejected) throw new Error("Trial catalog migration changed existing paid data or failed immutable-catalog checks");
    },
  },
];

// Focused fixture diagnostics are useful while developing this suite. A filtered
// run is always marked incomplete and cannot satisfy the full release gate.
const requestedScenario = process.env.BIDMI_PHASE13_SCENARIO?.trim();
const selectedCases = requestedScenario ? cases.filter((spec) => spec.id === requestedScenario) : cases;
if (requestedScenario && selectedCases.length !== 1) throw new Error(`Unknown Phase 13 scenario: ${requestedScenario}`);

async function runCase(spec) {
  caseNumber += 1;
  const suffix = `${caseNumber}_${randomUUID().replaceAll("-", "").slice(0, 6)}`;
  const source = `p12_src_${suffix}`;
  const restore = `p12_restore_${suffix}`;
  await createDatabase(source);
  await createDatabase(restore);
  await applyPrefix(source, spec.target);
  const client = await connect(source);
  await spec.setup(client);
  if (spec.preTargetDrift) await spec.preTargetDrift(client);
  const beforeIntegrityVerified = spec.checkIntegrity ? await spec.checkIntegrity(client, `${spec.id} pre-migration fixture`) : await verifyCatalogIntegrity(client, `${spec.id} pre-migration fixture`);
  const before = await spec.measure(client);
  await client.end();
  const backup = path.join(workspace, `${spec.id}.dump`);
  const dumpResult = await capture(pgDump, ["-Fc", "-d", `postgresql://${role}@127.0.0.1:${port}/${source}`, "-f", backup]);
  if (dumpResult.code !== 0) throw new Error(`Backup before ${spec.target} failed: ${dumpResult.stderr.slice(-1200)}`);
  const backupBytes = (await stat(backup)).size;
  const backupSha256 = createHash("sha256").update(await readFile(backup)).digest("hex");
  await applyMigration(source, spec.target);
  const changed = await connect(source);
  const afterIntegrityVerified = spec.checkIntegrity ? await spec.checkIntegrity(changed, `${spec.id} post-migration database`) : await verifyCatalogIntegrity(changed, `${spec.id} post-migration database`);
  const after = await spec.measure(changed);
  await changed.end();
  try {
    spec.verify(before, after);
  } catch (error) {
    throw new Error(`${error.message}; fixture evidence before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
  }
  const restoreIdentity = await connect(restore);
  await restoreIdentity.end();
  const restoreStarted = Date.now();
  const restored = await capture(pgRestore, ["-d", `postgresql://${role}@127.0.0.1:${port}/${restore}`, backup]);
  const restoreMs = Date.now() - restoreStarted;
  if (restored.code !== 0) throw new Error(`Restore of ${spec.target} to separate database failed: ${restored.stderr.slice(-1200)}`);
  const restoredClient = await connect(restore);
  const restoreIntegrityVerified = spec.checkIntegrity ? await spec.checkIntegrity(restoredClient, `${spec.id} restored backup`) : await verifyCatalogIntegrity(restoredClient, `${spec.id} restored backup`);
  const afterRestore = await spec.measure(restoredClient);
  await restoredClient.end();
  if (JSON.stringify(afterRestore) !== JSON.stringify(before)) throw new Error(`Restored snapshot differs from baseline for ${spec.target}`);
  const migrationSqlSha256 = createHash("sha256").update(await readFile(path.join(migrationsDir, spec.target, "migration.sql"))).digest("hex");
  const result = { id: spec.id, scenarioId: spec.id, target: spec.target, migrationName: spec.target, migrationSqlSha256, status: "PASSED", syntheticOnly: true, targetIdentityVerified: true, beforeIntegrityVerified, afterIntegrityVerified, restoreIntegrityVerified, backupBytes, backupSha256, restoreMs, before, after, restoreVerified: true };
  console.log(JSON.stringify(result));
  return result;
}

try {
  const init = await capture(initdb, ["-D", dataDir, "-U", role, "--auth-local=trust", "--auth-host=trust", "--encoding=UTF8", "--no-locale"]);
  if (init.code !== 0) throw new Error(`initdb failed: ${init.stderr.slice(-1200)}`);
  const portConfig = `\nlisten_addresses = '127.0.0.1'\nport = ${port}\nlogging_collector = off\nlog_min_messages = warning\nbidmi.test_instance = '${instanceId}'\n`;
  await writeFile(path.join(dataDir, "postgresql.conf"), portConfig, { flag: "a" });
  const start = await capture(pgCtl, ["-D", dataDir, "-l", logPath, "-w", "-t", "45", "start"]);
  if (start.code !== 0) throw new Error(`Disposable PostgreSQL failed to start: ${start.stderr.slice(-1200)}`);
  serverStarted = true;
  const control = await capture(pgControlData, ["-D", dataDir]);
  systemId = control.stdout.match(/Database system identifier:\s*(\d+)/)?.[1];
  if (control.code !== 0 || !systemId) throw new Error("Could not verify disposable PostgreSQL system identifier");
  for (const spec of selectedCases) results.push(await runCase(spec));
  console.log(JSON.stringify({ instanceId, port, systemId, databaseCases: results.length, scenarioIds: results.map((result) => result.id), completed: !requestedScenario && results.length === cases.length, selectedScenario: requestedScenario ?? null }));
} catch (error) {
  failure = error;
  console.error(`Phase 13 populated rehearsal failed: ${error.stack ?? error.message}`);
} finally {
  for (const client of openClients) await client.end().catch(() => {});
  if (serverStarted) {
    const stop = await capture(pgCtl, ["-D", dataDir, "-m", "fast", "-w", "-t", "45", "stop"]);
    if (stop.code !== 0) { console.error(`Disposable PostgreSQL shutdown failed: ${stop.stderr.slice(-1200)}`); failure ??= new Error("PostgreSQL shutdown failed"); }
  }
  try { await rm(workspace, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 }); } catch (error) { console.error(`Could not remove this runner's temporary directory: ${error.message}`); failure ??= error; }
  try {
    await writeFile(evidencePath, `${JSON.stringify({ instanceId, port, systemId, completed: !failure && !requestedScenario && results.length === cases.length, selectedScenario: requestedScenario ?? null, caseCount: results.length, expectedCaseCount: cases.length, failure: failure?.message ?? null, scenarios: results }, null, 2)}\n`, { flag: "wx" });
    console.log(`Phase 13 rehearsal evidence written: ${path.relative(repoDir, evidencePath)}`);
  } catch (error) {
    console.error(`Could not write this run's Phase 13 evidence file: ${error.message}`);
    failure ??= error;
  }
}

if (failure) process.exitCode = 1;
