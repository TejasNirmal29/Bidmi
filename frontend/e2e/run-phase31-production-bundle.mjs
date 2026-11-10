import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";

const frontendDirectory = process.cwd();
if (!frontendDirectory.endsWith(`${path.sep}frontend`)) {
  throw new Error("Run this production-bundle check from the frontend directory");
}

async function reservePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (port < 10_000) throw new Error("OS-selected preview port was outside the guarded high-port range");
  return port;
}

const port = await reservePort();
const baseUrl = `http://127.0.0.1:${port}`;
const preview = spawn(process.execPath, [path.resolve("node_modules/vite/bin/vite.js"), "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"], {
  cwd: frontendDirectory,
  windowsHide: true,
  stdio: "inherit",
});

async function waitForPreview() {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (preview.exitCode !== null) throw new Error("Production preview exited before readiness");
    try {
      const response = await fetch(baseUrl, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Production preview did not become ready");
}

let result = 1;
try {
  await waitForPreview();
  const cli = path.resolve("node_modules/@playwright/test/cli.js");
  const child = spawn(process.execPath, [cli, "test", "e2e/vendor-portal.spec.js", "--grep", "secure generic login forms require tenant context", "--trace=off", "--reporter=list"], {
    cwd: frontendDirectory,
    windowsHide: true,
    stdio: "inherit",
    env: {
      ...process.env,
      PLAYWRIGHT_BASE_URL: baseUrl,
      PLAYWRIGHT_API_BASE_URL: baseUrl,
      BIDMI_E2E_BACKEND_URL: baseUrl,
      PLAYWRIGHT_NO_WEB_SERVER: "1",
      PLAYWRIGHT_EXPECT_PRODUCTION: "1",
    },
  });
  result = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
} finally {
  if (preview.exitCode === null && preview.signalCode === null) {
    preview.kill("SIGTERM");
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 5000);
      preview.once("exit", () => { clearTimeout(timer); resolve(); });
    });
  }
}
process.exitCode = result;
