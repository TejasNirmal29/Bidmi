import { readFile } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Client } = pg;
const backendDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = path.resolve(backendDirectory, "..");
const statePath = path.join(repoRoot, ".phase14-local", "local-services.json");
const state = JSON.parse(await readFile(statePath, "utf8"));
const clusterRoot = path.resolve(state.clusterRoot);
const allowedRoot = path.join(repoRoot, ".phase14-local", "persistent-");
if (!clusterRoot.toLowerCase().startsWith(allowedRoot.toLowerCase())
  || state.database !== "bidmi_phase14_local"
  || state.role !== "bidmi_phase14"
  || Number(state.postgresPort) < 10_000
  || !Number.isInteger(Number(state.postgresPort))) {
  throw new Error("Local service manifest does not point to the marked Phase 14 disposable database");
}

const markerPath = path.join(clusterRoot, "BIDMI_PHASE14_DISPOSABLE.marker");
const marker = await readFile(markerPath, "utf8");
const markerValues = Object.fromEntries(marker.split(/\r?\n/).map((line) => line.split("=")).filter(([key, value]) => key && value));
const instanceId = markerValues.instanceId ?? (markerValues.runId ? `phase14-${markerValues.runId}` : "");
if (markerValues.database !== state.database || markerValues.port !== String(state.postgresPort) || instanceId !== state.instanceId) {
  throw new Error("Disposable cluster marker does not match local-services.json");
}

const databaseUrl = `postgresql://${state.role}@127.0.0.1:${state.postgresPort}/${state.database}`;
const client = new Client({ connectionString: databaseUrl, connectionTimeoutMillis: 3000 });
await client.connect();
try {
  const { rows: [identity] } = await client.query(`
    SELECT current_database() AS database_name, current_user AS database_user,
      regexp_replace(inet_server_addr()::text, '/(32|128)$', '') AS server_address,
      inet_server_port() AS server_port,
      (SELECT system_identifier::text FROM pg_control_system()) AS system_identifier,
      current_setting('bidmi.test_instance', true) AS instance_id
  `);
  if (identity.database_name !== state.database
    || identity.database_user !== state.role
    || identity.server_address !== "127.0.0.1"
    || Number(identity.server_port) !== Number(state.postgresPort)
    || identity.system_identifier !== String(state.systemId)
    || identity.instance_id !== instanceId) {
    throw new Error("Authenticated PostgreSQL identity does not match the marked Phase 14 disposable cluster");
  }
} finally {
  await client.end();
}

const childEnvironment = {
  PATH: process.env.PATH,
  Path: process.env.Path,
  SystemRoot: process.env.SystemRoot,
  WINDIR: process.env.WINDIR,
  TEMP: process.env.TEMP,
  TMP: process.env.TMP,
  NODE_ENV: "test",
  DATABASE_URL: databaseUrl,
  BIDMI_PHASE14_EXPECTED_DATABASE: state.database,
  BIDMI_PHASE14_EXPECTED_USER: state.role,
  BIDMI_PHASE14_EXPECTED_PORT: String(state.postgresPort),
  BIDMI_PHASE14_EXPECTED_SYSTEM_ID: String(state.systemId),
  BIDMI_PHASE14_INSTANCE_ID: instanceId,
  BIDMI_DEMO_SEED_PROFILE: "showcase",
  BIDMI_PHASE14_FIXTURE_FILE: path.join(repoRoot, ".phase14-local", "phase14-test-accounts.json"),
  HTTP_PROXY: "",
  HTTPS_PROXY: "",
  ALL_PROXY: "",
  NO_PROXY: "*",
  no_proxy: "*",
};

async function run(args, label) {
  const child = spawn(process.execPath, args, { cwd: backendDirectory, env: childEnvironment, stdio: "inherit", shell: false });
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (exitCode, signal) => resolve(exitCode ?? (signal ? 1 : 0)));
  });
  if (code !== 0) throw new Error(`${label} failed with exit code ${code}`);
}

await run([path.join(backendDirectory, "node_modules", "prisma", "build", "index.js"), "migrate", "deploy"], "Phase 14 disposable database migration");
await run([path.join(backendDirectory, "test", "seed-iravya-demo.mjs")], "Iravya Procurement demo seeding");
console.log("Verified and prepared only the marked Phase 14 disposable database.");
