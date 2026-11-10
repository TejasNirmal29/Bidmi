import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const apiBase = process.env.PHASE14_API_BASE;
const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));

test("Platform Admin login rate limit rejects the fourth request from one client IP", async ({ request }) => {
  expect(apiBase).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/api\/v1$/);
  const statuses = [];
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await request.post(`${apiBase}/auth/platform/login`, {
      data: { email: fixtures.platformAdmin.email, password: "deliberately-invalid-e2e-password" },
    });
    statuses.push(response.status());
    if (attempt < 3) expect(response.status()).toBe(401);
    else expect(response.status()).toBe(429);
  }
  expect(statuses).toEqual([401, 401, 401, 429]);
});
