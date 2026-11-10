import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

// Creates and destroys only a unique, local PostgreSQL cluster under the repo.
// It refuses to run unless the cluster identity marker, system identifier,
// synthetic role, database name, and loopback port all match this invocation.
const { Client } = pg;
const testDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(testDir, "..");
const repoDir = path.resolve(backendDir, "..");
const migrationsDir = path.join(backendDir, "prisma", "migrations");
const migrationDirectories = (await readdir(migrationsDir, { withFileTypes: true }))
  .filter((item) => item.isDirectory())
  .map((item) => item.name)
  .sort();
const env = {};
for (const key of ["PATH", "Path", "SystemRoot", "WINDIR", "ComSpec", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "USERPROFILE"]) {
  if (process.env[key]) env[key] = process.env[key];
}
const instanceId = `phase11-${randomUUID()}`;
const role = `bidmi_test_${randomUUID().replaceAll("-", "").slice(0, 10)}`;
const databaseNames = ["a", "b", "c"].map((suffix) => `bidmi_test_phase11_${suffix}_${randomUUID().replaceAll("-", "").slice(0, 6)}`);
const workspace = await mkdtemp(path.join(repoDir, ".phase11-pg-"));
const dataDir = path.join(workspace, "data");
const logPath = path.join(workspace, "postgres.log");
const backupPath = path.join(workspace, "before-legacy-integration-retirement.dump");
const pgRoot = process.env.BIDMI_TEST_POSTGRES_BIN || "C:\\Program Files\\PostgreSQL";
const platform = process.platform;
const childEnv = { ...env, NODE_ENV: "test", BIDMI_TEST_INSTANCE_ID: instanceId };
let serverStarted = false;
let error;
const results = {};

async function binary(name) {
  let candidates = [];
  try {
    const versions = (await readdir(pgRoot, { withFileTypes: true })).filter((entry) => entry.isDirectory() && /^\d+$/.test(entry.name)).sort((a, b) => Number(b.name) - Number(a.name));
    candidates = versions.map((entry) => path.join(pgRoot, entry.name, "bin", `${name}${platform === "win32" ? ".exe" : ""}`));
  } catch {
    candidates = [path.join(pgRoot, `${name}${platform === "win32" ? ".exe" : ""}`)];
  }
  for (const candidate of candidates) {
    try { await stat(candidate); return candidate; } catch {}
  }
  if (process.env.BIDMI_TEST_POSTGRES_BIN) throw new Error(`Missing PostgreSQL binary ${name} beneath BIDMI_TEST_POSTGRES_BIN`);
  return name;
}

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: childEnv, cwd: backendDir, stdio: "inherit", windowsHide: true, ...options });
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
}

function runCapture(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: childEnv, cwd: backendDir, stdio: ["ignore", "pipe", "pipe"], windowsHide: true, ...options });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve({ code: code ?? (signal ? 1 : 0), stdout, stderr }));
  });
}

async function getPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((err) => err ? reject(err) : resolve()));
  if (port < 10_000) throw new Error("OS-assigned PostgreSQL port is below the isolated high-port range");
  return port;
}

const [initdb, pgctl, controldata, psql, pgDump, pgRestore] = await Promise.all(["initdb", "pg_ctl", "pg_controldata", "psql", "pg_dump", "pg_restore"].map(binary));
const port = await getPort();
const adminUrl = `postgresql://${role}@127.0.0.1:${port}/postgres`;
let systemId;
const openClients = new Set();

async function connect(database) {
  const client = new Client({ connectionString: `postgresql://${role}@127.0.0.1:${port}/${database}`, connectionTimeoutMillis: 3000 });
  client.on("error", (err) => console.error(`Disposable database connection error (${database}): ${err.message}`));
  await client.connect();
  openClients.add(client);
  client.once("end", () => openClients.delete(client));
  const { rows: [identity] } = await client.query(`SELECT current_database() AS db, current_user AS role, inet_server_addr()::text AS address, inet_server_port() AS port, (SELECT system_identifier::text FROM pg_control_system()) AS system_id, current_setting('bidmi.test_instance', true) AS marker`);
  const address = identity.address?.replace(/^::ffff:/i, "").replace(/\/(32|128)$/, "");
  if (identity.db !== database || identity.role !== role || address !== "127.0.0.1" || Number(identity.port) !== port || identity.system_id !== systemId || identity.marker !== instanceId) {
    await client.end();
    throw new Error(`PostgreSQL identity mismatch for ${database}`);
  }
  return client;
}

async function psqlFile(database, file) {
  const verified = await connect(database);
  await verified.end();
  const code = await run(psql, ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", `postgresql://${role}@127.0.0.1:${port}/${database}`, "-f", file]);
  if (code !== 0) throw new Error(`psql failed applying ${path.basename(path.dirname(file))} to ${database} (exit ${code})`);
}

async function counts(database) {
  const client = await connect(database);
  try {
    const { rows: [row] } = await client.query(`
      SELECT
        (SELECT count(*)::int FROM "iravya_procurement_subscriptions" WHERE "organizationId" = 'phase11-org') AS subscriptions,
        (SELECT count(*)::int FROM "iravya_service_requests" WHERE "organizationId" = 'phase11-org') AS requests,
        (SELECT count(*)::int FROM "iravya_service_offers" WHERE "requestId" IN ('phase11-request-offer','phase11-request-failed')) AS offers,
        (SELECT count(*)::int FROM "iravya_procurement_webhook_events" WHERE "idempotency_key" = 'phase11-webhook-key') AS webhook_events,
        (SELECT count(*)::int FROM "iravya_procurement_sync_outbox" WHERE "id" = 'phase11-outbox') AS outbox_records,
        (SELECT count(*)::int FROM "iravya_service_requests" WHERE "organizationId" = 'phase11-org' AND "riplRequestId" IS NOT NULL) AS callback_refs,
        (SELECT count(*)::int FROM "iravya_service_requests" WHERE "organizationId" = 'phase11-org' AND "deliveryAttempts" > 0) AS retry_metadata,
        (SELECT count(*)::int FROM "iravya_service_requests" WHERE "organizationId" = 'phase11-org' AND "lastDeliveryError" IS NOT NULL) AS error_metadata,
        (SELECT count(*)::int FROM "iravya_service_requests" WHERE "organizationId" = 'phase11-org' AND "sentToRiplAt" IS NOT NULL) AS sent_timestamps,
        (SELECT max("sync_version")::int FROM "iravya_procurement_subscriptions" WHERE "organizationId" = 'phase11-org') AS sync_version,
        (SELECT string_agg("id" || ':' || "status"::text, ',' ORDER BY "id") FROM "iravya_service_requests" WHERE "organizationId" = 'phase11-org') AS request_states,
        (SELECT string_agg("tier"::text || ':' || "status"::text, ',' ORDER BY "id") FROM "iravya_procurement_subscriptions" WHERE "organizationId" = 'phase11-org') AS subscription_state
    `);
    return row;
  } finally { await client.end(); }
}

try {
  const code = await run(initdb, ["-D", dataDir, "-U", role, "--auth-local=trust", "--auth-host=trust", "--encoding=UTF8", "--no-locale"]);
  if (code !== 0) throw new Error("initdb failed for disposable Phase 11 cluster");
  await writeFile(path.join(dataDir, "postgresql.conf"), `\nlisten_addresses = '127.0.0.1'\nport = ${port}\nlogging_collector = off\nlog_min_messages = warning\nbidmi.test_instance = '${instanceId}'\n`, { flag: "a" });
  if (await run(pgctl, ["-D", dataDir, "-l", logPath, "-w", "-t", "30", "start"]) !== 0) throw new Error("Disposable PostgreSQL did not start");
  serverStarted = true;
  const control = await new Promise((resolve, reject) => {
    const child = spawn(controldata, ["-D", dataDir], { env: childEnv, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let out = ""; let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { out += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("exit", (status) => status === 0 ? resolve(out) : reject(new Error(`pg_controldata failed: ${stderr}`)));
  });
  systemId = control.match(/Database system identifier:\s*(\d+)/)?.[1];
  if (!systemId) throw new Error("Could not establish PostgreSQL system identifier");
  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  for (const database of databaseNames) await admin.query(`CREATE DATABASE "${database}"`);
  await admin.end();

  // Database A: exact Prisma deploy path for all migrations, verified against this cluster.
  const aUrl = `postgresql://${role}@127.0.0.1:${port}/${databaseNames[0]}`;
  const migrationEnv = { ...childEnv, DATABASE_URL: aUrl };
  const verifiedA = await connect(databaseNames[0]);
  await verifiedA.end();
  const migrate = await runCapture(process.execPath, [path.join(backendDir, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"], { env: migrationEnv });
  if (migrate.code !== 0) throw new Error(`Prisma migration deploy failed on Database A (${migrate.code}): ${(migrate.stdout + migrate.stderr).slice(-1200)}`);
  const diff = await runCapture(process.execPath, [path.join(backendDir, "node_modules", "prisma", "build", "index.js"), "migrate", "diff", "--from-config-datasource", "--to-schema", path.join(backendDir, "prisma", "schema.prisma"), "--exit-code"], { env: migrationEnv });
  results.schemaDiff = { exitCode: diff.code, output: (diff.stdout + diff.stderr).trim() };
  if (![0, 2].includes(diff.code)) throw new Error(`Prisma schema diff command failed (exit ${diff.code}): ${results.schemaDiff.output}`);
  const a = await connect(databaseNames[0]);
  const migrationRows = await a.query(`SELECT migration_name, checksum, finished_at, rolled_back_at FROM "_prisma_migrations" ORDER BY migration_name`);
  const applied = migrationRows.rows.filter((row) => row.finished_at && !row.rolled_back_at);
  const checksumMismatches = [];
  for (const row of applied) {
    const sqlPath = path.join(migrationsDir, row.migration_name, "migration.sql");
    const digest = createHash("sha256").update(await readFile(sqlPath)).digest("hex");
    if (digest !== row.checksum) checksumMismatches.push(row.migration_name);
  }
  results.databaseA = { appliedMigrations: applied.length, migrationHistoryRows: migrationRows.rows.length, failedOrRolledBack: migrationRows.rows.length - applied.length, localChecksumMismatches: checksumMismatches };
  if (applied.length !== migrationDirectories.length || migrationRows.rows.length !== migrationDirectories.length || checksumMismatches.length) throw new Error("Fresh Prisma migration history count/checksum verification failed");
  await a.end();

  // Database B: replay the checked-in SQL through the legacy integration retirement migration.
  const cutoff = "20261019130000_bidmi_owned_procurement";
  const cutoffIndex = migrationDirectories.indexOf(cutoff);
  if (cutoffIndex < 0) throw new Error(`Legacy integration retirement migration ${cutoff} is missing from the ${migrationDirectories.length}-migration chain`);
  const beforeSql = migrationDirectories.slice(0, cutoffIndex).map((name) => path.join(migrationsDir, name, "migration.sql"));
  console.log(`Database B: replaying ${beforeSql.length} pre-retirement migrations...`);
  for (const file of beforeSql) await psqlFile(databaseNames[1], file);
  const b = await connect(databaseNames[1]);
  console.log("Database B: inserting and validating synthetic Procurement history...");
  const businessPlan = await b.query(`SELECT "id" FROM "plans" WHERE "code"='BUSINESS' LIMIT 1`);
  if (!businessPlan.rows[0]) throw new Error("Synthetic database does not contain the historical BUSINESS plan");
  await b.query(`INSERT INTO "organizations" ("id","name","slug","status","planId","createdAt","updatedAt") VALUES ('phase11-org','Synthetic Phase 11 Org','phase11-org','ACTIVE',$1,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`, [businessPlan.rows[0].id]);
  await b.query(`INSERT INTO "users" ("id","email","name","passwordHash","role","organizationId","createdAt","updatedAt") VALUES ('phase11-user','phase11@example.invalid','Synthetic Phase 11 Buyer','not-a-login-credential','BUYER','phase11-org',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)`);
  await b.query(`
    INSERT INTO "iravya_procurement_subscriptions" ("id","organizationId","status","tier","monthlyRequestLimit","startsAt","createdAt","updatedAt","sync_version")
    VALUES ('phase11-sub','phase11-org','ACTIVE','TRIAL',12,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,7);
    INSERT INTO "iravya_service_requests" ("id","requestCode","organizationId","title","industry","department","deliveryLocation","status","requesterId","riplRequestId","deliveryAttempts","lastDeliveryError","sentToRiplAt","createdAt","updatedAt") VALUES
      ('phase11-request-offer','PH11-001','phase11-org','Synthetic request with offer','IT','Procurement','Synthetic location','SENT_TO_RIPL','phase11-user','ripl-fixture-001',3,'synthetic retry error',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
      ('phase11-request-failed','PH11-002','phase11-org','Synthetic failed request','IT','Procurement','Synthetic location','DELIVERY_FAILED','phase11-user','ripl-fixture-002',5,'synthetic failure',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP),
      ('phase11-request-no-offer','PH11-003','phase11-org','Synthetic request without offer','IT','Procurement','Synthetic location','SENT_TO_RIPL','phase11-user','ripl-fixture-003',2,'synthetic retry error',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP);
    INSERT INTO "iravya_service_offers" ("id","requestId","tier","price","serviceDetails","followUpDetails") VALUES
      ('phase11-offer','phase11-request-offer','L1',1.00,'synthetic','synthetic');
    INSERT INTO "iravya_procurement_webhook_events" ("idempotency_key") VALUES ('phase11-webhook-key');
    INSERT INTO "iravya_procurement_sync_outbox" ("id","organization_id","subscription_version","batch_number","payload")
    VALUES ('phase11-outbox','phase11-org',7,0,'{"synthetic":true}'::jsonb);
  `);
  results.before = await counts(databaseNames[1]);
  console.log(`Database B fixture counts: ${JSON.stringify(results.before)}`);
  const fixtureCheck = results.before;
  if (fixtureCheck.subscriptions !== 1 || fixtureCheck.requests !== 3 || fixtureCheck.offers !== 1 || fixtureCheck.webhook_events !== 1 || fixtureCheck.outbox_records !== 1 || fixtureCheck.callback_refs !== 3 || fixtureCheck.retry_metadata !== 3 || fixtureCheck.error_metadata !== 3 || fixtureCheck.sent_timestamps !== 3) throw new Error("Synthetic pre-migration fixture integrity check failed");
  await b.end();

  // Backup B immediately before the retirement migration, with digest and row snapshot.
  const dumpCode = await run(pgDump, ["-Fc", "-d", `postgresql://${role}@127.0.0.1:${port}/${databaseNames[1]}`, "-f", backupPath]);
  if (dumpCode !== 0) throw new Error("pg_dump failed before legacy integration retirement");
  const backupBytes = await readFile(backupPath);
  results.backup = { bytes: backupBytes.length, sha256: createHash("sha256").update(backupBytes).digest("hex") };

  // Apply the target and remaining SQL migrations in sequence.
  for (const name of migrationDirectories.slice(cutoffIndex)) await psqlFile(databaseNames[1], path.join(migrationsDir, name, "migration.sql"));
  console.log(`Database B: applied ${migrationDirectories.length - cutoffIndex} remaining migrations.`);
  const after = await connect(databaseNames[1]);
  const { rows: [retained] } = await after.query(`
    SELECT (SELECT count(*)::int FROM "iravya_procurement_subscriptions" WHERE "organizationId"='phase11-org') AS subscriptions,
           (SELECT count(*)::int FROM "iravya_service_requests" WHERE "organizationId"='phase11-org') AS requests,
           (SELECT count(*)::int FROM "iravya_service_offers" WHERE "requestId" IN ('phase11-request-offer','phase11-request-failed')) AS offers,
           (SELECT string_agg("id" || ':' || "status"::text, ',' ORDER BY "id") FROM "iravya_service_requests" WHERE "organizationId"='phase11-org') AS request_states,
           (SELECT string_agg("tier"::text || ':' || "status"::text, ',' ORDER BY "id") FROM "iravya_procurement_subscriptions" WHERE "organizationId"='phase11-org') AS subscription_state
  `);
  results.after = retained;
  if (results.after.subscriptions !== 1 || results.after.requests !== 3 || results.after.offers !== 1 || results.after.subscription_state !== results.before.subscription_state) throw new Error("Core Procurement customer records did not survive migration as expected");
  const retainedFk = await after.query(`SELECT count(*)::int AS violations FROM "iravya_procurement_subscriptions" s LEFT JOIN "organizations" o ON o."id"=s."organizationId" WHERE s."organizationId"='phase11-org' AND o."id" IS NULL`);
  results.after.foreignKeyViolations = retainedFk.rows[0].violations;
  if (results.after.foreignKeyViolations !== 0) throw new Error("Retained Procurement subscription has a broken organization reference");
  await after.end();
  const post = await connect(databaseNames[1]);
  const tableState = await post.query(`SELECT to_regclass('public.iravya_procurement_webhook_events') AS webhook_table, to_regclass('public.iravya_procurement_sync_outbox') AS outbox_table, (SELECT count(*)::int FROM "iravya_procurement_webhook_events" WHERE "idempotency_key"='phase11-webhook-key') AS retained_webhook_rows, (SELECT count(*)::int FROM "iravya_procurement_sync_outbox" WHERE "id"='phase11-outbox') AS retained_outbox_rows, (SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='iravya_service_requests' AND column_name IN ('riplRequestId','deliveryAttempts','lastDeliveryError','sentToRiplAt')) AS legacy_request_columns, (SELECT count(*)::int FROM information_schema.columns WHERE table_schema='public' AND table_name='iravya_procurement_subscriptions' AND column_name='sync_version') AS sync_version_column`);
  results.postMigrationObjects = tableState.rows[0];
  if (!results.postMigrationObjects.webhook_table || !results.postMigrationObjects.outbox_table || results.postMigrationObjects.retained_webhook_rows !== 1 || results.postMigrationObjects.retained_outbox_rows !== 1 || results.postMigrationObjects.legacy_request_columns !== 4 || results.postMigrationObjects.sync_version_column !== 1) {
    throw new Error("The migration did not preserve and retire legacy integration history as expected");
  }
  if (results.after.request_states !== "phase11-request-failed:DELIVERY_FAILED,phase11-request-no-offer:SENT_TO_RIPL,phase11-request-offer:SENT_TO_RIPL") {
    throw new Error(`Procurement request statuses were not preserved: ${results.after.request_states}`);
  }
  results.retainedLegacyHistory = {
    webhookEvents: results.before.webhook_events,
    outboxRecords: results.before.outbox_records,
    callbackReferences: results.before.callback_refs,
    deliveryAttemptValues: results.before.retry_metadata,
    deliveryErrorValues: results.before.error_metadata,
    sentTimestampValues: results.before.sent_timestamps,
    subscriptionSyncVersionValue: results.before.sync_version,
  };
  await post.end();

  // Restore the verified pre-migration backup into fresh Database C; never overwrite B.
  const restoreStart = Date.now();
  const verifiedC = await connect(databaseNames[2]);
  await verifiedC.end();
  const restoreCode = await run(pgRestore, ["-d", `postgresql://${role}@127.0.0.1:${port}/${databaseNames[2]}`, backupPath]);
  results.restoreMs = Date.now() - restoreStart;
  if (restoreCode !== 0) throw new Error("pg_restore failed into the separate empty Database C");
  results.restored = await counts(databaseNames[2]);
  const restoredDump = await run(pgDump, ["-Fc", "-d", `postgresql://${role}@127.0.0.1:${port}/${databaseNames[2]}`, "-f", path.join(workspace, "restored-check.dump")]);
  if (restoredDump !== 0) throw new Error("Could not verify restored database with a second archive dump");
  results.restoreVerified = JSON.stringify(results.restored) === JSON.stringify(results.before);
  if (!results.restoreVerified) throw new Error("Restored fixture counts or states differ from the pre-migration snapshot");

  console.log(JSON.stringify({ instanceId, port, systemId, migrationDirectories: migrationDirectories.length, databaseA: results.databaseA, schemaDiff: results.schemaDiff, before: results.before, backup: results.backup, after: results.after, retainedLegacyHistory: results.retainedLegacyHistory, postMigrationObjects: results.postMigrationObjects, restored: results.restored, restoreMs: results.restoreMs, restoreVerified: results.restoreVerified }, null, 2));
} catch (caught) {
  error = caught;
} finally {
  await Promise.all([...openClients].map((client) => client.end().catch(() => {})));
  if (serverStarted) {
    const stopCode = await run(await binary("pg_ctl"), ["-D", dataDir, "-m", "fast", "-w", "-t", "30", "stop"]).catch(() => 1);
    if (stopCode !== 0) error ??= new Error("PostgreSQL test cluster did not stop cleanly");
  }
  await rm(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 }).catch((caught) => { error ??= new Error(`Could not remove this run's disposable cluster: ${caught.message}`); });
}
if (error) {
  console.error(`Phase 11 disposable rehearsal failed: ${error.message}`);
  process.exitCode = 1;
}
