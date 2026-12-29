import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import path from "node:path";

const fixturePath = path.resolve(process.env.PHASE14_FIXTURE_FILE ?? "../.phase14-local/phase14-test-accounts.json");
const fixtures = JSON.parse(await readFile(fixturePath, "utf8"));
const demo = fixtures.phase14IravyaDemo;
const apiBase = `${process.env.BIDMI_E2E_BACKEND_URL?.replace(/\/$/, "")}/api/v1`;

async function login(page, account) {
  await page.goto(`/auth/buyer-login/${demo.organizationSlug}`);
  await page.getByPlaceholder("Email Address").fill(account.email);
  await page.getByPlaceholder("Password").fill(account.password);
  const responsePromise = page.waitForResponse((response) =>
    response.request().method() === "POST" && new URL(response.url()).pathname.endsWith("/api/v1/auth/buyer/login"),
  );
  await page.getByRole("button", { name: /sign in/i }).click();
  expect((await responsePromise).status()).toBe(200);
  await expect(page).toHaveURL(/\/buyer\/home/);
  const token = await page.evaluate(() => {
    const root = JSON.parse(localStorage.getItem("persist:root") || "{}");
    return JSON.parse(root.auth || "{}").accessToken;
  });
  expect(token).toBeTruthy();
  return token;
}

async function api(page, token, method, route, data) {
  const response = await page.request.fetch(`${apiBase}${route}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    ...(data !== undefined ? { data } : {}),
  });
  let payload = {};
  try { payload = await response.json(); } catch {}
  return { response, payload, data: payload?.data ?? payload };
}

test("Staff submits an Iravya request but only Admin can review it", async ({ browser }) => {
  test.setTimeout(120_000);
  expect(demo?.buyerStaff?.email).toBeTruthy();
  const staffContext = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL });
  const staffPage = await staffContext.newPage();
  const adminContext = await browser.newContext({ baseURL: process.env.PLAYWRIGHT_BASE_URL });
  const adminPage = await adminContext.newPage();
  try {
    const staffToken = await login(staffPage, demo.buyerStaff);
    const subscription = await api(staffPage, staffToken, "GET", "/bid/iravya-procurement/subscription");
    expect(subscription.response.status(), JSON.stringify(subscription.payload)).toBe(200);
    expect(subscription.data.tier).toBeTruthy();
    expect(subscription.data.catalogIndustries.map((industry) => industry.name)).toContain("Real Estate");

    const stamp = Date.now();
    const created = await api(staffPage, staffToken, "POST", "/bid/iravya-procurement/requests", {
      title: `Synthetic Staff Iravya request ${stamp}`,
      industry: "Real Estate",
      description: "Synthetic Staff submission and approval-boundary check.",
      deliveryLocation: [
        "Iravya delivery details",
        "Company / site: Synthetic Staff QA Site",
        "Contact person: Synthetic QA Contact",
        "Phone: +91 9876543210",
        "Street address: 1 Synthetic Test Road",
        "City: Pune",
        "State: Maharashtra",
        "PIN code: 411001",
      ].join("\n"),
      requiredBy: new Date(Date.now() + 21 * 86_400_000).toISOString(),
      urgency: "STANDARD",
      items: [{ category: "Furniture", itemName: "Executive Chairs", quantity: 2, unit: "Nos", specification: "Synthetic permission test item." }],
      attachments: [],
      submit: true,
    });
    expect(created.response.status(), JSON.stringify(created.payload)).toBe(201);
    const requestId = created.data.id;
    expect(requestId).toBeTruthy();
    expect(created.data.status).toBe("PENDING_APPROVAL");

    const deniedReview = await api(staffPage, staffToken, "POST", `/bid/iravya-procurement/requests/${requestId}/review`, {
      decision: "APPROVE",
      note: "Staff cannot approve requests.",
    });
    expect(deniedReview.response.status()).toBe(403);
    const stillPending = await api(staffPage, staffToken, "GET", `/bid/iravya-procurement/requests/${requestId}`);
    expect(stillPending.response.status()).toBe(200);
    expect(stillPending.data.status).toBe("PENDING_APPROVAL");

    const adminToken = await login(adminPage, demo.buyer);
    const reviewed = await api(adminPage, adminToken, "POST", `/bid/iravya-procurement/requests/${requestId}/review`, {
      decision: "APPROVE",
      note: "Synthetic Admin approval of Staff-submitted request.",
    });
    expect(reviewed.response.status(), JSON.stringify(reviewed.payload)).toBe(200);
    expect(reviewed.data.status).toBe("APPROVED");
    const persisted = await api(staffPage, staffToken, "GET", `/bid/iravya-procurement/requests/${requestId}`);
    expect(persisted.data.status).toBe("APPROVED");
  } finally {
    await Promise.all([staffContext.close(), adminContext.close()]);
  }
});
