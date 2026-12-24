import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import net from "node:net";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";

const directory = path.dirname(fileURLToPath(import.meta.url));
const backendDirectory = path.resolve(directory, "..");
const workspaceRoot = path.resolve(backendDirectory, "..");
const cliArgs = process.argv.slice(2);
let focusedTestFile;
const migrationsOnly = cliArgs.length === 1 && cliArgs[0] === "--migrations-only";
if (cliArgs.length && !migrationsOnly) {
  if (cliArgs.length !== 2 || cliArgs[0] !== "--file") throw new Error("Only '--file <relative .test.mts path>' is supported");
  const requested = cliArgs[1];
  const resolved = path.resolve(backendDirectory, requested);
  const testRoot = path.resolve(backendDirectory, "src") + path.sep;
  if (path.isAbsolute(requested) || requested.includes("..") || requested.includes("\\") || !requested.endsWith(".test.mts") || !resolved.startsWith(testRoot)) throw new Error("Focused test must be a normalized relative .test.mts path under backend/src");
  const targetStat = await stat(resolved).catch(() => null);
  if (!targetStat?.isFile()) throw new Error("Focused test file does not exist");
  focusedTestFile = path.relative(backendDirectory, resolved).split(path.sep).join("/");
}
const { Client } = pg;
const platform = process.platform;
const environment = {};
let activeChild;
let stopRequested = 0;
process.once("SIGINT", () => { stopRequested = 130; activeChild?.kill(); });
process.once("SIGTERM", () => { stopRequested = 143; activeChild?.kill(); });
for (const key of ["PATH", "Path", "SystemRoot", "WINDIR", "ComSpec", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "USERPROFILE"]) {
  if (process.env[key]) environment[key] = process.env[key];
}
// Keep direct node-postgres Date serialization aligned with the test cluster's UTC sessions.
environment.TZ = "UTC";

function findPostgresBin() {
  if (process.env.BIDMI_TEST_POSTGRES_BIN) return process.env.BIDMI_TEST_POSTGRES_BIN;
  if (platform !== "win32") return "";
  const versionsDirectory = "C:\\Program Files\\PostgreSQL";
  return versionsDirectory;
}

async function resolvePostgresBinary(name) {
  const configured = findPostgresBin();
  if (configured && configured.endsWith("PostgreSQL")) {
    const { readdir, stat } = await import("node:fs/promises");
    const versions = (await readdir(configured, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && /^\d+$/.test(entry.name))
      .sort((a, b) => Number(b.name) - Number(a.name));
    for (const version of versions) {
      const candidate = path.join(configured, version.name, "bin", `${name}${platform === "win32" ? ".exe" : ""}`);
      try { await stat(candidate); return candidate; } catch {}
    }
  }
  if (configured) {
    const candidate = path.join(configured, `${name}${platform === "win32" ? ".exe" : ""}`);
    await stat(candidate).catch(() => { throw new Error(`PostgreSQL binary is missing: ${candidate}`); });
    return candidate;
  }
  return name;
}

function run(binary, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { env: environment, stdio: "inherit", windowsHide: true, ...options });
    activeChild = child;
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (activeChild === child) activeChild = undefined;
      resolve(code ?? (signal ? 1 : 0));
    });
  });
}

async function reserveLoopbackPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (port < 10_000) throw new Error("OS-selected test PostgreSQL port was not in the isolated high-port range");
  return port;
}

const tempDirectory = await mkdtemp(path.join(workspaceRoot, ".phase10-pg-"));
const dataDirectory = path.join(tempDirectory, "data");
const logFile = path.join(tempDirectory, "postgres.log");
const configFile = path.join(tempDirectory, ".env.test");
const instanceId = `phase10-${randomUUID()}`;
const databaseName = `bidmi_test_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
const user = "bidmi_test_runner";
const port = await reserveLoopbackPort();
const initdb = await resolvePostgresBinary("initdb");
const pgctl = await resolvePostgresBinary("pg_ctl");
const pgControlData = await resolvePostgresBinary("pg_controldata");
let serverStarted = false;
let status = 1;

try {
  status = await run(initdb, ["-D", dataDirectory, "-U", user, "--auth-local=trust", "--auth-host=trust", "--encoding=UTF8", "--no-locale"]);
  if (status !== 0) throw new Error("initdb failed for fresh disposable cluster");
  await writeFile(path.join(dataDirectory, "postgresql.conf"), `\nlisten_addresses = '127.0.0.1'\nunix_socket_directories = ''\nport = ${port}\nlogging_collector = off\nlog_min_messages = warning\ntimezone = 'UTC'\nbidmi.test_instance = '${instanceId}'\n`, { flag: "a" });
  status = await run(pgctl, ["-D", dataDirectory, "-l", logFile, "-w", "-t", "30", "start"]);
  if (status !== 0) {
    const log = await readFile(logFile, "utf8").catch(() => "");
    const tail = log.split(/\r?\n/).slice(-40).map((line) => line
      .replace(/(password|secret|token)=\S+/gi, "$1=[redacted]")
      .replace(/postgres(?:ql)?:\/\/\S+/gi, "[redacted connection string]"))
      .filter(Boolean);
    if (tail.length) console.error(`Sanitized PostgreSQL startup log:\n${tail.join("\n")}`);
    throw new Error("Fresh disposable PostgreSQL did not start");
  }
  serverStarted = true;

  const admin = new Client({ connectionString: `postgresql://${user}@127.0.0.1:${port}/postgres`, connectionTimeoutMillis: 3000 });
  try {
    await admin.connect();
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    // Raw pg pools created directly by integration tests must use the same
    // UTC session semantics as backend/src/lib/prisma.mts. PostgreSQL's
    // timestamp-without-zone comparisons otherwise inherit the host locale.
    await admin.query(`ALTER ROLE "${user}" SET timezone TO 'UTC'`);
  } finally {
    await admin.end().catch(() => {});
  }

  const control = await new Promise((resolve, reject) => {
    const child = spawn(pgControlData, ["-D", dataDirectory], { env: environment, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve(stdout) : reject(new Error(`pg_controldata failed: ${stderr}`)));
  });
  const systemIdentifier = control.match(/Database system identifier:\s*(\d+)/)?.[1];
  if (!systemIdentifier) throw new Error("Could not read fresh PostgreSQL system identifier");

  await writeFile(configFile, [
    "BIDMI_TEST_TARGET_KIND=DISPOSABLE_POSTGRES_CLUSTER",
    `BIDMI_TEST_DATABASE_URL=postgresql://${user}@127.0.0.1:${port}/${databaseName}`,
    `BIDMI_TEST_EXPECTED_DATABASE=${databaseName}`,
    `BIDMI_TEST_EXPECTED_USER=${user}`,
    `BIDMI_TEST_EXPECTED_PORT=${port}`,
    `BIDMI_TEST_EXPECTED_SYSTEM_ID=${systemIdentifier}`,
    `BIDMI_TEST_INSTANCE_ID=${instanceId}`,
    "BIDMI_TEST_NETWORK_ALLOWLIST=",
    "",
  ].join("\n"));

  const childEnv = { ...environment, BIDMI_TEST_CONFIG_FILE: configFile };
  const commands = migrationsOnly ? ["migrate-deploy"] : ["migrate-deploy", "test"];
  for (const command of commands) {
    const args = [path.join(directory, "run-isolated.mjs"), command];
    if (command === "test" && focusedTestFile) args.push("--file", focusedTestFile);
    const code = await run(process.execPath, args, { cwd: backendDirectory, env: childEnv });
    if (code !== 0) throw new Error(`Isolated ${command} command failed with exit code ${code}`);
  }
  status = 0;
} finally {
  if (serverStarted) {
    const stopCode = await run(pgctl, ["-D", dataDirectory, "-m", "fast", "-w", "-t", "30", "stop"]);
    if (stopCode !== 0) status = 1;
  }
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await rm(tempDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 250 });
      break;
    } catch (error) {
      if (attempt === 4) {
        console.error(`Temporary PostgreSQL cleanup failed for this run only: ${error.message}`);
        status = 1;
      } else {
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
    }
  }
  if (stopRequested) status = stopRequested;
}
process.exitCode = status;
