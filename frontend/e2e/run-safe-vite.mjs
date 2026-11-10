import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import net from "node:net";

const environment = {};
for (const key of ["PATH", "Path", "SystemRoot", "WINDIR", "ComSpec", "TEMP", "TMP", "APPDATA", "LOCALAPPDATA", "USERPROFILE"]) {
  if (process.env[key]) environment[key] = process.env[key];
}
const configuredBackend = process.env.BIDMI_E2E_BACKEND_URL?.trim();
if (!configuredBackend) {
  throw new Error("BIDMI_E2E_BACKEND_URL must explicitly identify the isolated local API; refusing the default port 5000");
}
let backendUrl;
try { backendUrl = new URL(configuredBackend); } catch { throw new Error("BIDMI_E2E_BACKEND_URL must be an explicit loopback HTTP URL"); }
if (backendUrl.protocol !== "http:"
  || backendUrl.hostname !== "127.0.0.1"
  || !backendUrl.port
  || Number(backendUrl.port) < 10_000
  || Number(backendUrl.port) > 65_535
  || backendUrl.username
  || backendUrl.password
  || backendUrl.pathname !== "/"
  || backendUrl.search
  || backendUrl.hash) {
  throw new Error("BIDMI_E2E_BACKEND_URL must use http://127.0.0.1 on an explicit isolated high port, without credentials or a path");
}
// Keep browser API requests same-origin through Vite's allowlisted loopback proxy.
// This avoids weakening the backend's exact CORS origin just for the test port.
environment.BIDMI_LOCAL_API_ORIGIN = backendUrl.origin;
environment.VITE_BASE_URL = "";
const port = Number(process.env.BIDMI_E2E_PORT ?? "51001");
if (!Number.isInteger(port) || port < 10_000 || port > 65_535) {
  throw new Error("BIDMI_E2E_PORT must be an isolated high loopback port");
}
const server = net.createServer();
await new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));

const environmentDirectory = await mkdtemp(path.join(os.tmpdir(), "bidmi-vite-test-env-"));
environment.NODE_ENV = "test";
environment.BIDMI_E2E_PORT = String(port);
environment.VITE_API_BASE_URL = "";
environment.VITE_BACKEND_URL = "";
environment.BIDMI_TEST_VITE_ENV_DIR = environmentDirectory;
const vite = path.resolve("node_modules/vite/bin/vite.js");
const child = spawn(process.execPath, [
  vite,
  "--host", "127.0.0.1",
  "--port", String(port),
  "--strictPort",
  "--mode", "test",
], { cwd: process.cwd(), env: environment, stdio: "inherit", windowsHide: true });

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (child.exitCode == null && child.signalCode == null) child.kill(signal === "SIGINT" ? "SIGINT" : "SIGTERM");
}
process.once("SIGINT", () => { void shutdown("SIGINT"); });
process.once("SIGTERM", () => { void shutdown("SIGTERM"); });

let code = 1;
try {
  code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (exitCode, signal) => resolve(exitCode ?? (signal ? 1 : 0)));
  });
} finally {
  await rm(environmentDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exitCode = code;
