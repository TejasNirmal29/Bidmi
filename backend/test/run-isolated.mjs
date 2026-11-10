import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import pg from "pg";
import { createTestChildEnvironment, validateTestTargetConfig } from "./isolation-policy.mjs";

const { Client } = pg;
const directory = path.dirname(fileURLToPath(import.meta.url));
const backendDirectory = path.resolve(directory, "..");
const requestedConfigPath = process.env.BIDMI_TEST_CONFIG_FILE;
const configPath = requestedConfigPath ? path.resolve(requestedConfigPath) : path.join(backendDirectory, ".env.test");
const forbiddenDatabaseCommands = new Set(["migrate dev", "migrate reset", "db push", "db seed", "seed"]);

if (requestedConfigPath) {
  const tempRoot = `${path.resolve(os.tmpdir())}${path.sep}`.toLowerCase();
  const workspaceRoot = `${path.resolve(backendDirectory, "..")}${path.sep}`.toLowerCase();
  if ((!configPath.toLowerCase().startsWith(tempRoot) && !configPath.toLowerCase().startsWith(workspaceRoot)) || path.basename(configPath).toLowerCase() !== ".env.test") {
    throw new Error("BIDMI_TEST_CONFIG_FILE must be a .env.test file in the operating-system temporary directory or repository workspace");
  }
}

const args = process.argv.slice(2);
const command = args[0] ?? "test";
const commandArgs = args.slice(1);
if (!new Set(["test", "migrate-deploy"]).has(command)) {
  throw new Error("Supported isolated commands are: test, migrate-deploy");
}
if (commandArgs.some((arg) => forbiddenDatabaseCommands.has(arg.toLowerCase()))) {
  throw new Error("Destructive or seed commands are not available through the isolated test runner");
}
let focusedTestFile;
if (commandArgs.length) {
  if (command !== "test" || commandArgs.length !== 2 || commandArgs[0] !== "--file") {
    throw new Error("Only 'test --file <relative .test.mts path>' is supported");
  }
  const requested = commandArgs[1];
  if (path.isAbsolute(requested) || requested.includes("..") || requested.includes("\\")) throw new Error("Focused test path must be a normalized repository-relative path");
  const resolved = path.resolve(backendDirectory, requested);
  const testRoot = path.resolve(backendDirectory, "src") + path.sep;
  if (!resolved.startsWith(testRoot) || !requested.endsWith(".test.mts")) throw new Error("Focused test must be an existing .test.mts file inside backend/src");
  const details = await import("node:fs/promises").then(({ stat }) => stat(resolved).catch(() => null));
  if (!details?.isFile()) throw new Error("Focused test file does not exist");
  focusedTestFile = path.relative(backendDirectory, resolved).split(path.sep).join("/");
}

const rawConfig = dotenv.parse(await readFile(configPath));
const allowedConfigKeys = new Set([
  "BIDMI_TEST_TARGET_KIND",
  "BIDMI_TEST_DATABASE_URL",
  "BIDMI_TEST_EXPECTED_DATABASE",
  "BIDMI_TEST_EXPECTED_USER",
  "BIDMI_TEST_EXPECTED_PORT",
  "BIDMI_TEST_EXPECTED_SYSTEM_ID",
  "BIDMI_TEST_INSTANCE_ID",
  "BIDMI_TEST_NETWORK_ALLOWLIST",
]);
for (const key of Object.keys(rawConfig)) {
  if (!allowedConfigKeys.has(key)) throw new Error(`Unsupported key in .env.test: ${key}`);
}
const config = { ...rawConfig, NODE_ENV: "test" };
const target = validateTestTargetConfig(config);
const childEnvironment = createTestChildEnvironment(config);

const client = new Client({ connectionString: config.BIDMI_TEST_DATABASE_URL, connectionTimeoutMillis: 3000 });
try {
  await client.connect();
  const result = await client.query(`
    SELECT current_database() AS database_name,
           current_user AS database_user,
           inet_server_addr()::text AS server_address,
           inet_server_port() AS server_port,
           (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier,
           current_setting('bidmi.test_instance', true) AS instance_id
  `);
  const identity = result.rows[0];
  const mismatchedFields = [];
  if (identity.database_name !== config.BIDMI_TEST_EXPECTED_DATABASE) mismatchedFields.push("database");
  if (identity.database_user !== config.BIDMI_TEST_EXPECTED_USER) mismatchedFields.push("user");
  const serverAddress = identity.server_address?.replace(/^::ffff:/i, "").replace(/\/(?:32|128)$/, "");
  if (serverAddress !== target.url.hostname) mismatchedFields.push("server address");
  if (Number(identity.server_port) !== target.port) mismatchedFields.push("server port");
  if (identity.system_identifier !== config.BIDMI_TEST_EXPECTED_SYSTEM_ID) mismatchedFields.push("PostgreSQL system identifier");
  if (identity.instance_id !== config.BIDMI_TEST_INSTANCE_ID) mismatchedFields.push("disposable instance marker");
  if (mismatchedFields.length) {
    const addressForDiagnostics = identity.server_address == null ? "null" : String(identity.server_address).replace(/[^0-9a-fA-F:.]/g, "?");
    throw new Error(`Connected PostgreSQL identity mismatch: ${mismatchedFields.join(", ")}; reported address ${addressForDiagnostics}`);
  }
} finally {
  await client.end().catch(() => {});
}

const runnerArgs = command === "test"
  ? ["--import", "tsx", "--experimental-test-module-mocks", "--test", "--test-concurrency=1", focusedTestFile ?? "src/**/*.test.mts"]
  : [path.join(backendDirectory, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"];
const binary = process.execPath;
childEnvironment.NODE_OPTIONS = [
  childEnvironment.NODE_OPTIONS,
  `--require=${path.join(directory, "block-external-network.cjs")}`,
].filter(Boolean).join(" ");
const child = spawn(binary, runnerArgs, {
  cwd: backendDirectory,
  env: childEnvironment,
  stdio: "inherit",
  shell: false,
});
const exitCode = await new Promise((resolve, reject) => {
  child.once("error", reject);
  child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
});
process.exitCode = exitCode;
