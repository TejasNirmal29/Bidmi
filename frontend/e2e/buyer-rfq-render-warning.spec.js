import { expect, test } from "@playwright/test";
import path from "node:path";

const stateDirectory = process.env.PHASE2_STORAGE_STATE_DIRECTORY;
if (!stateDirectory) throw new Error("PHASE2_STORAGE_STATE_DIRECTORY must point to isolated synthetic browser states");
test.use({ storageState: path.join(stateDirectory, "buyer-admin.json") });

test("RFQ options initialize without React render-phase form updates", async ({ page }) => {
  const renderPhaseWarnings = [];
  page.on("console", (message) => {
    if (message.type() === "error" && /Cannot update (?:a component|during an existing state transition)/i.test(message.text())) {
      renderPhaseWarnings.push(message.text());
    }
  });
  const optionsResponse = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/bid/options/rfq-form");
  await page.goto("/buyer/create-bid", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Create Bid" })).toBeVisible();
  expect((await optionsResponse).status()).toBe(200);
  await expect(page.getByTestId("rfq-requesting-department").getByRole("combobox")).toBeVisible();
  expect(renderPhaseWarnings).toEqual([]);
});
