import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  outputDir: process.env.PLAYWRIGHT_OUTPUT_DIR ?? "./test-results",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? `http://127.0.0.1:${process.env.BIDMI_E2E_PORT ?? "51001"}`,
    browserName: "chromium",
    launchOptions: {
      timeout: 15_000,
      ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
      ...(process.env.BIDMI_PLAYWRIGHT_BLOCK_EXTERNAL === "1"
        ? { args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] }
        : {}),
    },
    actionTimeout: 15_000,
    navigationTimeout: 60_000,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chrome",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: process.env.PLAYWRIGHT_NO_WEB_SERVER === "1" ? undefined : {
    command: "node e2e/run-safe-vite.mjs",
    url: `http://127.0.0.1:${process.env.BIDMI_E2E_PORT ?? "51001"}/auth/platform`,
    reuseExistingServer: false,
    timeout: 60_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 3_000 },
    stdout: "pipe",
    stderr: "pipe",
  },
});
