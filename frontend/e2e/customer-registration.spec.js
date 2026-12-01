import { expect, test } from "@playwright/test";

const success = (data, message = "ok") => ({ success: true, data, message });

test("buyer registration submits safe details and shows generic email confirmation", async ({ page }) => {
  await page.route("**/api/v1/auth/customer-registration", async (route) => {
    expect(route.request().method()).toBe("POST");
    const body = route.request().postDataJSON();
    expect(body.email).toBe("buyer@example.test");
    expect(body.password).toBe("StrongPass1!");
    expect(body.organizationSlug).toBe("synthetic-buyer");
    await route.fulfill({ json: success({ message: "If the details are eligible, a verification email will be sent." }) });
  });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/auth/buyer-register");
  await page.getByRole("heading", { name: "Create a buyer profile" }).waitFor();
  await page.getByLabel("Your name").fill("Synthetic Buyer");
  await page.getByLabel("Work email").fill("buyer@example.test");
  await page.getByLabel("Organization name").fill("Synthetic Buyer Ltd");
  await page.getByLabel("Company Portal ID").fill("synthetic-buyer");
  await page.getByLabel("Password", { exact: true }).fill("StrongPass1!");
  await page.getByLabel("Confirm password").fill("StrongPass1!");
  await page.getByRole("button", { name: "Send verification email" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(page.getByText(/No trial or product access is activated/)).toBeVisible();
  let resendRequested = false;
  await page.route("**/api/v1/auth/customer-registration/resend", async (route) => {
    resendRequested = true;
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON().email).toBe("buyer@example.test");
    await route.fulfill({ json: success({ message: "If a pending registration exists, a new verification email will be sent." }) });
  });
  await page.getByRole("button", { name: "Resend verification email" }).click();
  await expect.poll(() => resendRequested).toBe(true);
  await expect(page.getByRole("link", { name: "Forgot password?" })).toHaveAttribute("href", "/auth/forgot-password?portal=buyer");
  const metrics = await page.evaluate(() => ({
    horizontalOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    unnamedInputs: [...document.querySelectorAll("input")].filter((input) => !input.labels?.length && !input.getAttribute("aria-label")).length,
  }));
  expect(metrics).toEqual({ horizontalOverflow: false, unnamedInputs: 0 });
});

test("email verification completes once and directs the synthetic tenant to login", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/v1/auth/customer-registration/verify", async (route) => {
    calls += 1;
    expect(route.request().postDataJSON().token).toBe("a".repeat(64));
    await route.fulfill({ json: success({ completed: true, organizationSlug: "synthetic-buyer" }, "Email verified") });
  });
  await page.setViewportSize({ width: 768, height: 900 });
  await page.goto(`/auth/verify-email#token=${"a".repeat(64)}`);
  await expect.poll(() => calls).toBe(1);
  await expect(page.getByRole("heading", { name: "Email verified" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Sign in and view plans|Continue to login|Sign in/i })).toHaveAttribute("href", "/auth/buyer-login/synthetic-buyer");
  await expect(page).toHaveURL(/\/auth\/verify-email$/);
});

test("expired verification shows an accessible resend path", async ({ page }) => {
  await page.route("**/api/v1/auth/customer-registration/verify", (route) => route.fulfill({ status: 400, json: { success: false, message: "expired" } }));
  let resent = false;
  await page.route("**/api/v1/auth/customer-registration/resend", async (route) => {
    resent = true;
    expect(route.request().postDataJSON().email).toBe("buyer@example.test");
    await route.fulfill({ json: success({ message: "If eligible, sent" }) });
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`/auth/verify-email#token=${"b".repeat(64)}`);
  await expect(page.getByRole("heading", { name: "Verification link unavailable" })).toBeVisible();
  await page.getByLabel("Registration email").fill("buyer@example.test");
  await page.getByRole("button", { name: "Resend verification email" }).click();
  await expect.poll(() => resent).toBe(true);
});
