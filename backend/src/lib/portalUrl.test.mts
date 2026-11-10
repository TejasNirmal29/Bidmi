import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mapPool } from "./mapPool.mts";
import {
  resolvePortalOrigin,
  vendorBidUrl,
  vendorLoginUrl,
  vendorPortalEntryUrl,
} from "./portalUrl.mts";

describe("mapPool", () => {
  it("runs with concurrency and preserves order", async () => {
    const started: number[] = [];
    const results = await mapPool([1, 2, 3, 4], 2, async (n) => {
      started.push(n);
      await new Promise((r) => setTimeout(r, 5));
      return n * 10;
    });
    assert.deepEqual(
      results.map((r) => (r.status === "fulfilled" ? r.value : null)),
      [10, 20, 30, 40],
    );
    assert.equal(started.length, 4);
  });
});

describe("portalUrl", () => {
  it("strips trailing /vendor from VENDOR_PORTAL_URL", () => {
    const prevVendor = process.env.VENDOR_PORTAL_URL;
    const prevFront = process.env.FRONTEND_URL;
    process.env.VENDOR_PORTAL_URL = "https://app.example.com/vendor";
    delete process.env.FRONTEND_URL;
    try {
      assert.equal(resolvePortalOrigin(), "https://app.example.com");
      assert.equal(
        vendorBidUrl("rfq-1"),
        "https://app.example.com/vendor/bids/rfq-1",
      );
      assert.equal(
        vendorLoginUrl("acme"),
        "https://app.example.com/auth/vendor-login/acme",
      );
      assert.equal(
        vendorPortalEntryUrl(),
        "https://app.example.com/vendor/home",
      );
      assert.equal(
        vendorPortalEntryUrl(true, "iravya-supplier-demo"),
        "https://app.example.com/auth/vendor-login/iravya-supplier-demo",
      );
    } finally {
      if (prevVendor === undefined) delete process.env.VENDOR_PORTAL_URL;
      else process.env.VENDOR_PORTAL_URL = prevVendor;
      if (prevFront === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = prevFront;
    }
  });

  it("strips trailing /vendor from FRONTEND_URL fallback", () => {
    const prevVendor = process.env.VENDOR_PORTAL_URL;
    const prevFront = process.env.FRONTEND_URL;
    delete process.env.VENDOR_PORTAL_URL;
    process.env.FRONTEND_URL = "https://app.example.com/vendor/";
    try {
      assert.equal(resolvePortalOrigin(), "https://app.example.com");
    } finally {
      if (prevVendor === undefined) delete process.env.VENDOR_PORTAL_URL;
      else process.env.VENDOR_PORTAL_URL = prevVendor;
      if (prevFront === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = prevFront;
    }
  });
});
