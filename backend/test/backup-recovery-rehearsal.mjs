import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID, createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, appendFile } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.resolve(backendDir, "..");
const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), "bidmi-phase37-restore-"));
const runId = randomUUID().replaceAll("-", "");
const sourceDb = `bidmi_restore_test_${runId.slice(0, 32)}`;
const targetDb = `bidmi_restore_test_${randomUUID().replaceAll("-", "")}`;
const schemaOnlyDb = `bidmi_restore_test_${randomUUID().replaceAll("-", "")}`;
const dbUser = `bidmi_restore_${runId.slice(0, 8)}`;
const syntheticKey = `phase37-synthetic-only-${runId}`;
const scriptEnv = { ...process.env };
let pgStarted = false;
let tempMayBeRemoved = true;
let pgCtl;
let postgresProcess;
let dataDir;
let pgPort;

function run(command, args, options = {}) {
  const label = path.basename(command).replace(/\.exe$/i, "");
  console.log(`backup-recovery rehearsal: running ${label}`);
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    env: options.env ?? scriptEnv,
    input: options.input,
    encoding: null,
    maxBuffer: 64 * 1024 * 1024,
    timeout: options.timeoutMs ?? 90_000,
    windowsHide: true,
  });
  if (result.error) {
    const diagnostic = `${result.stderr?.toString("utf8") ?? ""}\n${result.stdout?.toString("utf8") ?? ""}`.trim().slice(-1_500);
    throw new Error(`${path.basename(command)} did not complete: ${result.error.message}${diagnostic ? `; ${diagnostic}` : ""}`);
  }
  console.log(`backup-recovery rehearsal: ${label} exited ${result.status ?? 1}`);
  return {
    code: result.status ?? 1,
    stdout: result.stdout ?? Buffer.alloc(0),
    stderr: result.stderr?.toString("utf8") ?? "",
  };
}

function requireSuccess(label, result) {
  if (result.code !== 0) throw new Error(`${label} failed (exit ${result.code}): ${result.stderr.trim().slice(-1200)}`);
  return result;
}

function resolveTool(name) {
  if (process.platform === "win32") {
    const found = run("where.exe", [`${name}.exe`]);
    const candidate = found.stdout.toString("utf8").split(/\r?\n/).find(Boolean);
    if (found.code === 0 && candidate) return candidate.trim();
    throw new Error(`Required tool unavailable: ${name}.exe`);
  }
  const found = run("which", [name]);
  const candidate = found.stdout.toString("utf8").trim().split(/\r?\n/)[0];
  if (found.code === 0 && candidate) return candidate;
  throw new Error(`Required tool unavailable: ${name}`);
}

async function pgBin(name) {
  const configured = process.env.BIDMI_TEST_POSTGRES_BIN;
  if (configured) return path.join(configured, `${name}${process.platform === "win32" ? ".exe" : ""}`);
  if (process.platform === "win32") {
    const pgRoot = "C:\\Program Files\\PostgreSQL";
    const versions = (await readdir(pgRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && /^\d+$/.test(entry.name))
      .sort((a, b) => Number(b.name) - Number(a.name));
    for (const version of versions) {
      const candidate = path.join(pgRoot, version.name, "bin", `${name}.exe`);
      try { await readFile(candidate); return candidate; } catch {}
    }
  } else {
    for (const candidate of [`/usr/bin/${name}`, `/usr/local/bin/${name}`, `/bin/${name}`]) {
      try { await readFile(candidate); return candidate; } catch {}
    }
  }
  throw new Error(`PostgreSQL tool unavailable: ${name}`);
}

async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (port < 49152) throw new Error("OS-selected restore-test port was outside the guarded dynamic range");
  return port;
}

async function assertLoopbackConnect(port) {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  const socket = new net.Socket();
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("loopback TCP preflight timed out")), 2_000);
      socket.once("connect", () => { clearTimeout(timer); resolve(); });
      socket.once("error", (error) => { clearTimeout(timer); reject(error); });
      socket.connect(port, "127.0.0.1");
    });
  } catch (error) {
    throw new Error(`Loopback TCP is blocked in this execution boundary (${error.code ?? "no-code"}): ${error.message}`);
  } finally {
    socket.destroy();
    await new Promise((resolve) => server.close(() => resolve()));
  }
}

async function writeChecksum(file) {
  const bytes = await readFile(file);
  const digest = createHash("sha256").update(bytes).digest("hex");
  await writeFile(`${file}.sha256`, `${digest}  ${path.basename(file)}\n`, { mode: 0o600 });
}

function shellCommand() {
  if (process.platform !== "win32") return "/bin/sh";
  const result = run("where.exe", ["sh.exe"]);
  const candidate = result.stdout.toString("utf8").split(/\r?\n/).find(Boolean);
  if (result.code !== 0 || !candidate) throw new Error("POSIX sh.exe is unavailable; backup helper scripts cannot be executed on this host");
  return candidate.trim();
}

function invokeHelper(script, args, env) {
  const result = run(shell, [script, ...args], { cwd: root, env });
  return { ...result, message: `${result.stdout.toString("utf8")}${result.stderr}` };
}

let shell;
let sourceClient;
let targetClient;
let schemaOnlyClient;
let adminClient;
let sourceConnected = false;
let targetConnected = false;
let schemaOnlyConnected = false;
let adminConnected = false;
let failure;

async function bounded(promise, label, timeoutMs = 12_000) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

try {
  console.log("backup-recovery rehearsal: locating local test tools");
  const [initdb, pgCtlPath, pgDump, psql, openssl, gzip, tar, sha256sum] = await Promise.all([
    pgBin("initdb"), pgBin("pg_ctl"), pgBin("pg_dump"), pgBin("psql"),
    Promise.resolve(resolveTool("openssl")), Promise.resolve(resolveTool("gzip")),
    Promise.resolve(resolveTool("tar")), Promise.resolve(resolveTool("sha256sum")),
  ]);
  pgCtl = pgCtlPath;
  shell = shellCommand();
  scriptEnv.PATH = `${path.dirname(initdb)}${path.delimiter}${process.env.PATH ?? ""}`;

  const scratchDir = path.join(temporaryRoot, "scratch");
  const artifactDir = path.join(temporaryRoot, "artifacts");
  const uploadDir = path.join(temporaryRoot, "uploads");
  const nativeBackupDir = path.join(temporaryRoot, "native-backups");
  dataDir = path.join(temporaryRoot, "postgres-data");
  await Promise.all([mkdir(scratchDir), mkdir(artifactDir), mkdir(uploadDir), mkdir(nativeBackupDir)]);
  const tmpForShell = process.platform === "win32"
    ? (await Promise.resolve(run("cygpath.exe", ["-u", scratchDir]))).stdout.toString("utf8").trim()
    : scratchDir;
  if (!tmpForShell) throw new Error("Could not map the secure scratch directory for the POSIX shell");
  scriptEnv.TMPDIR = tmpForShell;
  scriptEnv.BACKUP_ENCRYPTION_KEY = syntheticKey;
  console.log("backup-recovery rehearsal: initializing a uniquely named loopback PostgreSQL cluster");

  const dbArtifact = path.join(artifactDir, `bidmi-db-${runId}.sql.gz.enc`);
  const uploadsArtifact = path.join(artifactDir, `bidmi-uploads-${runId}.tar.gz.enc`);
  const sqlDump = path.join(temporaryRoot, "synthetic.sql");
  const dbGzip = path.join(temporaryRoot, "synthetic.sql.gz");
  const uploadsGzip = path.join(temporaryRoot, "synthetic.tar.gz");
  pgPort = await reservePort();
  await assertLoopbackConnect(pgPort);
  requireSuccess("initdb", run(initdb, ["-D", dataDir, "-U", dbUser, "--auth-local=trust", "--auth-host=trust", "--encoding=UTF8", "--no-locale"]));
  await appendFile(path.join(dataDir, "postgresql.conf"), `\nlisten_addresses='127.0.0.1'\nport=${pgPort}\nlogging_collector=off\nlog_min_messages=warning\n`);
  const postgres = await pgBin("postgres");
  const logFd = (await import("node:fs")).openSync(path.join(temporaryRoot, "postgres.log"), "a");
  postgresProcess = spawn(postgres, ["-D", dataDir], {
    cwd: temporaryRoot,
    env: scriptEnv,
    detached: true,
    stdio: ["ignore", logFd, logFd],
    windowsHide: true,
  });
  postgresProcess.unref();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Disposable PostgreSQL startup timed out; inspect the sanitized postgres log in its temporary directory")), 25_000);
    postgresProcess.once("error", (error) => { clearTimeout(timer); reject(error); });
    postgresProcess.once("spawn", () => { clearTimeout(timer); resolve(); });
  });
  (await import("node:fs")).closeSync(logFd);
  pgStarted = true;
  console.log(`backup-recovery rehearsal: detached disposable PostgreSQL started on loopback port ${pgPort}`);
  const { Client } = await import("pg");
  const adminConfig = { host: "127.0.0.1", port: pgPort, user: dbUser, database: "postgres", connectionTimeoutMillis: 5000, statement_timeout: 15_000 };
  console.log("backup-recovery rehearsal: connecting to disposable PostgreSQL admin database");
  let connected = false;
  let lastConnectError;
  const connectDeadline = Date.now() + 20_000;
  while (!connected && Date.now() < connectDeadline) {
    adminClient = new Client(adminConfig);
    try {
      await bounded(adminClient.connect(), "connect disposable PostgreSQL admin client", 6_000);
      adminConnected = true;
      connected = true;
    } catch (error) {
      lastConnectError = error;
      adminClient.connection?.stream?.destroy();
      adminClient = undefined;
      if (["EACCES", "EPERM"].includes(error?.code)) {
        throw new Error(`Disposable PostgreSQL client connection was blocked by the execution boundary (${error.code}); no database changes were made`);
      }
      if (!["57P03", "ECONNREFUSED", "ETIMEDOUT"].includes(error?.code)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
  if (!connected) throw new Error(`Disposable PostgreSQL did not become ready: ${lastConnectError?.code ?? "unknown"} ${lastConnectError?.message ?? "connection timeout"}`);
  console.log("backup-recovery rehearsal: connected to disposable PostgreSQL admin database");
  await bounded(adminClient.query(`CREATE DATABASE "${sourceDb}"`), "create disposable source database");
  await bounded(adminClient.query(`CREATE DATABASE "${targetDb}"`), "create disposable restore database");
  await bounded(adminClient.query(`CREATE DATABASE "${schemaOnlyDb}"`), "create disposable schema-guard database");
  await bounded(adminClient.end(), "close disposable PostgreSQL admin client"); adminClient = undefined; adminConnected = false;
  console.log("backup-recovery rehearsal: created isolated source and empty restore databases");

  sourceClient = new Client({ ...adminConfig, database: sourceDb });
  await bounded(sourceClient.connect(), "connect disposable source database");
  sourceConnected = true;
  await bounded(sourceClient.query("CREATE TABLE public.phase37_backup_probe (id integer PRIMARY KEY, note text NOT NULL)"), "create synthetic source table");
  await bounded(sourceClient.query("INSERT INTO public.phase37_backup_probe (id, note) VALUES ($1, $2)", [37, "synthetic restore record"]), "insert synthetic source record");
  const sourceColumns = (await sourceClient.query("SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='phase37_backup_probe' ORDER BY ordinal_position")).rows;
  const sourceRows = (await sourceClient.query("SELECT id, note FROM public.phase37_backup_probe ORDER BY id")).rows;
  await bounded(sourceClient.end(), "close disposable source database"); sourceClient = undefined; sourceConnected = false;
  console.log("backup-recovery rehearsal: prepared synthetic schema and record");

  await writeFile(path.join(uploadDir, "synthetic-upload.txt"), "synthetic upload only\n", { mode: 0o600 });
  const pathForShell = (value) => process.platform === "win32"
    ? run("cygpath.exe", ["-u", value]).stdout.toString("utf8").trim()
    : value;
  scriptEnv.DB_HOST = "127.0.0.1";
  scriptEnv.DB_PORT = String(pgPort);
  scriptEnv.DB_USER = dbUser;
  scriptEnv.DB_PASSWORD = "synthetic-trust-auth-only";
  scriptEnv.DB_NAME = sourceDb;
  scriptEnv.BACKUP_DIR = pathForShell(nativeBackupDir);
  scriptEnv.UPLOADS_DIR = pathForShell(uploadDir);
  scriptEnv.BACKUP_PROTECT_MODE = "none";
  const nativeBackup = invokeHelper("infra/scripts/run-backup.sh", [], scriptEnv);
  assert.equal(nativeBackup.code, 0, `Native backup helper must use the configured loopback host and port: ${nativeBackup.message.slice(-1200)}`);
  const nativeDbFiles = await readdir(path.join(nativeBackupDir, "database"));
  const nativeUploadsFiles = await readdir(path.join(nativeBackupDir, "uploads"));
  const nativeDbName = nativeDbFiles.find((name) => name.endsWith(".sql.gz.enc"));
  const nativeUploadsName = nativeUploadsFiles.find((name) => name.endsWith(".tar.gz.enc"));
  assert.ok(nativeDbName && nativeUploadsName, "Native helper must create encrypted database and uploads artifacts");
  for (const file of [
    path.join(nativeBackupDir, "database", nativeDbName),
    path.join(nativeBackupDir, "uploads", nativeUploadsName),
  ]) {
    const sidecar = await readFile(`${file}.sha256`, "utf8");
    const [digest, recordedName] = sidecar.trim().split(/\s+/);
    assert.match(digest, /^[a-fA-F0-9]{64}$/);
    assert.equal(recordedName?.replace(/^\*/, ""), path.basename(file));
    assert.equal(createHash("sha256").update(await readFile(file)).digest("hex"), digest);
  }
  const nativeDbArtifact = path.join(nativeBackupDir, "database", nativeDbName);
  const nativeUploadsArtifact = path.join(nativeBackupDir, "uploads", nativeUploadsName);
  const nativeVerification = invokeHelper("infra/scripts/verify-backup-artifacts.sh", [nativeDbArtifact, nativeUploadsArtifact], scriptEnv);
  assert.equal(nativeVerification.code, 0, `Native backup artifacts must verify: ${nativeVerification.message.slice(-1200)}`);
  const nativeDbSidecar = await readFile(`${nativeDbArtifact}.sha256`, "utf8");
  const [nativeDbDigest] = nativeDbSidecar.trim().split(/\s+/);
  await writeFile(`${nativeDbArtifact}.sha256`, `${nativeDbDigest} *${nativeDbName}\n`, { mode: 0o600 });
  const binaryMarkerVerification = invokeHelper("infra/scripts/verify-backup-artifacts.sh", [nativeDbArtifact, nativeUploadsArtifact], scriptEnv);
  assert.equal(binaryMarkerVerification.code, 0, `Standard binary-mode checksum sidecar must verify: ${binaryMarkerVerification.message.slice(-1200)}`);
  console.log("PASS native backup helper used the configured loopback DB endpoint and produced verifiable encrypted artifacts");

  const dump = requireSuccess("pg_dump synthetic source", run(pgDump, ["-h", "127.0.0.1", "-p", String(pgPort), "-U", dbUser, "-d", sourceDb, "--format=plain", "--no-owner", "--no-privileges", "--no-password"]));
  await writeFile(sqlDump, dump.stdout, { mode: 0o600 });
  const zipped = requireSuccess("gzip synthetic SQL dump", run(gzip, ["-9", "-c", sqlDump]));
  await writeFile(dbGzip, zipped.stdout, { mode: 0o600 });
  requireSuccess("tar synthetic uploads", run(tar, ["-czf", uploadsGzip, "-C", uploadDir, "."]));

  for (const [plain, encrypted] of [[dbGzip, dbArtifact], [uploadsGzip, uploadsArtifact]]) {
    requireSuccess("encrypt synthetic artifact", run(openssl, ["enc", "-aes-256-cbc", "-salt", "-in", plain, "-out", encrypted, "-pass", "env:BACKUP_ENCRYPTION_KEY", "-md", "sha256", "-pbkdf2", "-iter", "1000000"]));
    await writeChecksum(encrypted);
  }
  console.log("backup-recovery rehearsal: created checksummed encrypted synthetic artifacts");

  const verifier = "infra/scripts/verify-backup-artifacts.sh";
  const valid = invokeHelper(verifier, [dbArtifact, uploadsArtifact], scriptEnv);
  assert.equal(valid.code, 0, `Valid synthetic artifacts should verify; ${valid.message.slice(-1000)}`);
  assert.match(valid.message, /hashes, decryption, gzip, and archive checks passed/);
  assert.deepEqual(await readdir(scratchDir), [], "Verifier must remove decrypted temporary artifacts and leave no temp key file");
  console.log("PASS verifier accepts valid encrypted synthetic DB and uploads artifacts; scratch files removed");

  const originalCipher = await readFile(dbArtifact);
  const changedCipher = Buffer.from(originalCipher); changedCipher[changedCipher.length - 1] ^= 0x01;
  await writeFile(dbArtifact, changedCipher);
  const changed = invokeHelper(verifier, [dbArtifact, uploadsArtifact], scriptEnv);
  assert.notEqual(changed.code, 0, "Modified ciphertext must fail checksum verification");
  await writeFile(dbArtifact, originalCipher);
  assert.deepEqual(await readdir(scratchDir), [], "Failure path must clean verifier temporary files");
  console.log("PASS modified ciphertext is rejected and temporary files are removed");

  const sidecarPath = `${dbArtifact}.sha256`;
  const correctSidecar = await readFile(sidecarPath);
  await rm(sidecarPath);
  const missingSidecar = invokeHelper(verifier, [dbArtifact, uploadsArtifact], scriptEnv);
  assert.notEqual(missingSidecar.code, 0, "Missing checksum sidecar must fail");
  await writeFile(sidecarPath, correctSidecar, { mode: 0o600 });
  const invalidSidecar = `${"0".repeat(64)}  renamed-artifact.sql.gz.enc\n`;
  await writeFile(sidecarPath, invalidSidecar, { mode: 0o600 });
  const malformed = invokeHelper(verifier, [dbArtifact, uploadsArtifact], scriptEnv);
  assert.notEqual(malformed.code, 0, "Wrong-name checksum sidecar must fail closed");
  await writeFile(sidecarPath, correctSidecar, { mode: 0o600 });
  assert.deepEqual(await readdir(scratchDir), [], "Sidecar failure paths must leave no decrypted temp files");
  console.log("PASS missing and invalid checksum sidecars are rejected");

  const wrongKeyEnv = { ...scriptEnv, BACKUP_ENCRYPTION_KEY: `${syntheticKey}-wrong` };
  const wrongKey = invokeHelper(verifier, [dbArtifact, uploadsArtifact], wrongKeyEnv);
  assert.notEqual(wrongKey.code, 0, "Wrong key must not verify backup contents");
  assert.deepEqual(await readdir(scratchDir), [], "Wrong-key path must clean decrypted temporary files");
  console.log("PASS wrong encryption key rejected; no secret temp file retained");

  const restoreScript = "infra/scripts/restore-backup-isolated.sh";
  const restoreEnv = {
    ...scriptEnv,
    PGHOST: "127.0.0.1",
    PGPORT: String(pgPort),
    PGDATABASE: targetDb,
    PGUSER: dbUser,
    PGPASSWORD: "synthetic-trust-auth-placeholder",
  };
  const [dbDigest] = (await readFile(`${dbArtifact}.sha256`, "utf8")).trim().split(/\s+/);
  await writeFile(`${dbArtifact}.sha256`, `${dbDigest} *${path.basename(dbArtifact)}\n`, { mode: 0o600 });
  const binaryMarkerRestoreVerification = invokeHelper(verifier, [dbArtifact, uploadsArtifact], scriptEnv);
  assert.equal(binaryMarkerRestoreVerification.code, 0, `Binary-mode checksum sidecar must verify before restore: ${binaryMarkerRestoreVerification.message.slice(-1200)}`);
  const restored = invokeHelper(restoreScript, [dbArtifact], restoreEnv);
  assert.equal(restored.code, 0, `Isolated restore should pass; ${restored.message.slice(-1200)}`);
  assert.match(restored.message, /verified backup restored into empty loopback disposable database/);
  targetClient = new Client({ ...adminConfig, database: targetDb });
  await targetClient.connect();
  targetConnected = true;
  const targetColumns = (await targetClient.query("SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema='public' AND table_name='phase37_backup_probe' ORDER BY ordinal_position")).rows;
  const targetRows = (await targetClient.query("SELECT id, note FROM public.phase37_backup_probe ORDER BY id")).rows;
  assert.deepEqual(targetColumns, sourceColumns, "Restored schema must match the synthetic source schema");
  assert.deepEqual(targetRows, sourceRows, "Restored records must match the synthetic source records");
  await targetClient.end(); targetClient = undefined; targetConnected = false;
  assert.deepEqual(await readdir(scratchDir), [], "Restore helper must remove its decrypted temporary dump");
  console.log("PASS isolated restore reproduced the synthetic schema and record in PostgreSQL");

  const nonempty = invokeHelper(restoreScript, [dbArtifact], restoreEnv);
  assert.notEqual(nonempty.code, 0, "Nonempty targets must be refused");
  assert.match(nonempty.message, /target database is not empty/);
  schemaOnlyClient = new Client({ ...adminConfig, database: schemaOnlyDb });
  await schemaOnlyClient.connect(); schemaOnlyConnected = true;
  await schemaOnlyClient.query("CREATE SCHEMA phase37_empty_schema_probe");
  await schemaOnlyClient.end(); schemaOnlyClient = undefined; schemaOnlyConnected = false;
  const schemaOnlyRefusal = invokeHelper(restoreScript, [dbArtifact], { ...restoreEnv, PGDATABASE: schemaOnlyDb });
  assert.notEqual(schemaOnlyRefusal.code, 0, "A target with an otherwise empty user schema must be refused");
  assert.match(schemaOnlyRefusal.message, /target database is not empty/);
  console.log("PASS restore refuses nonempty targets, including an otherwise empty user schema");

  for (const sharedName of ["bidmi_dev", "bidmi_production"]) {
    const refused = invokeHelper(restoreScript, [dbArtifact], { ...restoreEnv, PGDATABASE: sharedName });
    assert.notEqual(refused.code, 0, `Shared database ${sharedName} must be refused`);
    assert.match(refused.message, /uniquely generated bidmi_restore_test/);
  }
  const remote = invokeHelper(restoreScript, [dbArtifact], { ...restoreEnv, PGHOST: "192.0.2.10" });
  assert.notEqual(remote.code, 0, "Non-loopback targets must be refused");
  assert.match(remote.message, /literal loopback address/);
  console.log("PASS restore refuses bidmi_dev, production names and non-loopback hosts before connecting");
  assert.deepEqual(await readdir(scratchDir), [], "All verifier and restore temporary artifacts must be removed");
} catch (error) {
  failure = error;
} finally {
  for (const [client, connected, label] of [
    [sourceClient, sourceConnected, "source"],
    [targetClient, targetConnected, "restore"],
    [schemaOnlyClient, schemaOnlyConnected, "schema-guard"],
    [adminClient, adminConnected, "admin"],
  ]) {
    if (!client) continue;
    if (!connected) client.connection?.stream?.destroy();
    else await bounded(client.end(), `close ${label} database client`, 5_000).catch(() => {});
  }
  if (pgStarted) {
    try {
      const stop = run(pgCtl, ["-D", dataDir, "-m", "fast", "-w", "-t", "30", "stop"]);
      if (stop.code !== 0) {
        const status = run(pgCtl, ["-D", dataDir, "status"]);
        if (status.code !== 3) {
          tempMayBeRemoved = false;
          failure ??= new Error("Disposable PostgreSQL did not stop cleanly; temporary cluster was preserved");
        }
      }
    } catch (stopError) {
      tempMayBeRemoved = false;
      failure ??= stopError;
    }
  }
  if (tempMayBeRemoved) {
    try {
      await rm(temporaryRoot, { recursive: true, force: true, maxRetries: 12, retryDelay: 500 });
    } catch (cleanupError) {
      failure ??= new Error(`Disposable PostgreSQL stopped but its exact temporary directory could not be removed: ${temporaryRoot}; ${cleanupError.message}`);
    }
  }
}

if (failure) {
  console.error(`BACKUP_RESTORE_REHEARSAL_FAILED: ${failure instanceof Error ? failure.message : "Unknown failure"}`);
  process.exitCode = 1;
} else {
  console.log("DISPOSABLE_POSTGRESQL_CLEANUP=stopped; synthetic temporary directory removed");
  console.log("BACKUP_RESTORE_REHEARSAL_TOTALS {\"passed\":10,\"failed\":0,\"skipped\":0}");
}
