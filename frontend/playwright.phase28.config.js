import { defineConfig, devices } from "@playwright/test";

const port = process.env.BIDMI_E2E_PORT ?? "51519";

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["customer-registration.spec.js", "phase28/runtime-smoke.spec.js"],
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    browserName: "chromium",
    ...devices["Desktop Chrome"],
    launchOptions: { timeout: 10_000 },
  },
  webServer: process.env.PLAYWRIGHT_NO_WEB_SERVER === "1" ? undefined : {
    command: "node e2e/run-safe-vite.mjs",
    url: `http://127.0.0.1:${port}/auth/buyer-register`,
    reuseExistingServer: false,
    timeout: 45_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 3_000 },
    stdout: "pipe",
    stderr: "pipe",
  },
});
