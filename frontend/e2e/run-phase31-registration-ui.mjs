import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";

const frontendDirectory = process.cwd();
if (!frontendDirectory.endsWith(`${path.sep}frontend`)) {
  throw new Error("Run this registration UI check from the frontend directory");
}

async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (port < 10_000) throw new Error("OS-selected test port was outside the guarded high-port range");
  return port;
}

const [webPort, unusedApiPort] = await Promise.all([reservePort(), reservePort()]);
const env = {
  ...process.env,
  NODE_ENV: "test",
  PLAYWRIGHT_BASE_URL: `http://127.0.0.1:${webPort}`,
  BIDMI_E2E_PORT: String(webPort),
  BIDMI_E2E_BACKEND_URL: `http://127.0.0.1:${unusedApiPort}`,
};
const cli = path.resolve("node_modules/@playwright/test/cli.js");
const child = spawn(process.execPath, [
  cli,
  "test",
  "e2e/customer-registration.spec.js",
  "e2e/phase28/runtime-smoke.spec.js",
  "--trace=off",
  "--reporter=list",
], { cwd: frontendDirectory, env, windowsHide: true, stdio: "inherit" });

process.exitCode = await new Promise((resolve, reject) => {
  child.once("error", reject);
  child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
});
