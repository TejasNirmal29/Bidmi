import { expect, test } from "@playwright/test";

const catalog = {
  plans: [
    { code: "BASIC", name: "Basic", description: "Basic organization plan", features: {}, limits: {}, procurement: { enabled: true, tier: "SILVER", offerTiers: ["L1"] }, prices: [] },
    { code: "BUSINESS", name: "Business", description: "Business organization plan", features: {}, limits: {}, procurement: { enabled: true, tier: "GOLD", offerTiers: ["L1", "L2"] }, prices: [] },
    { code: "ENTERPRISE", name: "Enterprise", description: "Enterprise organization plan", features: {}, limits: {}, procurement: { enabled: true, tier: "DIAMOND", offerTiers: ["L1", "L2", "L3"] }, prices: [], contactSales: true },
  ],
  availableIntervals: [],
  trial: null,
  checkoutReady: false,
  policyBlockers: ["Commercial approvals are pending"],
};

const viewports = [
  { name: "large desktop", width: 1920, height: 1080 },
  { name: "wide desktop", width: 1440, height: 900 },
  { name: "desktop", width: 1024, height: 768 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "mobile", width: 375, height: 812 },
];

test("database plan pricing remains responsive, accessible, and explicit about Procurement mapping", async ({ page }, testInfo) => {
  await page.route("**/api/v1/billing/catalog", (route) => route.fulfill({ json: { success: true, data: catalog } }));

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto("/plans");
    await expect(page.getByRole("main")).toBeVisible({ timeout: 30000 });
    await expect(page.getByRole("heading", { level: 1, name: "Choose a plan for your team" })).toBeVisible();
    await expect(page.getByText("SILVER · L1 · planned")).toBeVisible();
    await expect(page.getByText("GOLD · L1 + L2 · planned")).toBeVisible();
    await expect(page.getByText("DIAMOND · L1 + L2 + L3 · planned")).toBeVisible();
    await expect(page.getByText("The mapping alone does not activate Procurement access. Existing organization authorization remains in effect.").first()).toBeVisible();
    await expect(page.getByText("Commercial approvals are pending")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Pricing pending approval" }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Create buyer profile to view plans" }).first()).toBeEnabled();
    await expect(page.getByText(/₹\s?[\d,]+/)).toHaveCount(0);
    // Enterprise contact is a non-binding enquiry and remains available while checkout approval is pending.
    await expect(page.getByRole("button", { name: "Contact sales" })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${viewport.name} has horizontal overflow`).toBe(true);
    const accessibilityFindings = await page.evaluate(() => {
      const isVisible = (element) => Boolean(element.getClientRects().length);
      const controls = [...document.querySelectorAll("a, button, input, select, textarea, [role='button']")].filter(isVisible);
      const unnamedControls = controls.filter((element) => {
        const accessibleName = element.getAttribute("aria-label")
          || element.getAttribute("aria-labelledby")
          || element.getAttribute("title")
          || element.innerText
          || element.value;
        return !accessibleName?.trim();
      });
      const headings = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter(isVisible).map((heading) => Number(heading.tagName.slice(1)));
      const missingImageTextAlternatives = [...document.querySelectorAll("img")].filter((image) => isVisible(image) && !image.hasAttribute("alt") && image.getAttribute("role") !== "presentation");
      return {
        unnamedControls: unnamedControls.length,
        missingImageTextAlternatives: missingImageTextAlternatives.length,
        firstHeadingIsLevelOne: headings[0] === 1,
        headingLevelJumps: headings.slice(1).some((level, index) => level > headings[index] + 1),
      };
    });
    expect(accessibilityFindings, `${viewport.name} accessibility structure`).toEqual({
      unnamedControls: 0,
      missingImageTextAlternatives: 0,
      firstHeadingIsLevelOne: true,
      headingLevelJumps: false,
    });

    if (viewport.name === "wide desktop" || viewport.name === "mobile") {
      await page.screenshot({ path: testInfo.outputPath(`phase9-pricing-${viewport.width}.png`), fullPage: true });
    }
  }
});
