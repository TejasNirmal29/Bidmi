import test from "node:test";
import assert from "node:assert/strict";

import {
  vendorCanAccessRfq,
  isPublicOpenRfq,
  quotesUnsealedForBuyer,
  sanitizeRfqForVendor,
  sanitizeRfqForBuyer,
} from "./rfq-visibility.mts";

function isUploaderOwnedPath(fileUrl: string, userId: string): boolean {
  const fileName = fileUrl.split(/[/\\]/).pop() ?? fileUrl;
  return fileName.startsWith(`u-${userId}-`);
}

test("vendorCanAccessRfq denies cross-org public RFQs", () => {
  const rfq = {
    organizationId: "org-a",
    rfqType: "PUBLIC",
    vendorSelectionMode: "OPEN",
    invitedVendors: [],
  };
  assert.equal(isPublicOpenRfq(rfq), true);
  assert.equal(vendorCanAccessRfq(rfq, "vendor-1", "org-a"), true);
  assert.equal(vendorCanAccessRfq(rfq, "vendor-1", "org-b"), false);
  assert.equal(vendorCanAccessRfq(rfq, "vendor-1", null), false);
});

test("vendorCanAccessRfq allows invited private RFQs only in same org", () => {
  const rfq = {
    organizationId: "org-a",
    rfqType: "PRIVATE",
    vendorSelectionMode: "SPECIFIC",
    invitedVendors: [{ vendorId: "vendor-1" }],
  };
  assert.equal(vendorCanAccessRfq(rfq, "vendor-1", "org-a"), true);
  assert.equal(vendorCanAccessRfq(rfq, "vendor-2", "org-a"), false);
  assert.equal(vendorCanAccessRfq(rfq, "vendor-1", "org-b"), false);
  assert.equal(vendorCanAccessRfq(rfq, "vendor-1", null), false);
  assert.equal(
    vendorCanAccessRfq(
      { ...rfq, organizationId: null },
      "vendor-1",
      "org-a",
    ),
    false,
  );
});

test("uploader ownership uses full user id prefix", () => {
  const userId = "01900000-0000-7000-8000-000000000099";
  const owned = `/uploads/org/u-${userId}-rfq-123.pdf`;
  const legacy = `/uploads/org/u-${userId.slice(0, 8)}-rfq-123.pdf`;
  const other = `/uploads/org/u-01900000-0000-7000-8000-000000000098-rfq-123.pdf`;
  assert.equal(isUploaderOwnedPath(owned, userId), true);
  assert.equal(isUploaderOwnedPath(legacy, userId), false);
  assert.equal(isUploaderOwnedPath(other, userId), false);
});

test("sealed RFQs stay sealed while OPEN even with live bidding", () => {
  const sealedOpen = {
    vendorSelectionMode: "SEALED",
    status: "OPEN",
    commercialUnsealedAt: null,
  };
  assert.equal(quotesUnsealedForBuyer(sealedOpen), false);
  assert.equal(
    quotesUnsealedForBuyer({ ...sealedOpen, status: "PUBLISHED" }),
    false,
  );
  assert.equal(
    quotesUnsealedForBuyer({ ...sealedOpen, status: "CLOSED" }),
    true,
  );
  assert.equal(
    quotesUnsealedForBuyer({
      ...sealedOpen,
      commercialUnsealedAt: new Date(),
    }),
    true,
  );
  assert.equal(
    quotesUnsealedForBuyer({ vendorSelectionMode: "SPECIFIC", status: "OPEN" }),
    true,
  );
});

test("sanitizeRfqForVendor strips peer vendor IDs on sealed RFQs", () => {
  const rfq = {
    vendorSelectionMode: "SEALED",
    status: "OPEN",
    invitedVendors: [{ vendorId: "v1" }, { vendorId: "v2" }],
    quotations: [
      { vendorId: "v1", status: "SUBMITTED" },
      { vendorId: "v2", status: "SUBMITTED" },
    ],
    negotiations: [{ vendorId: "v2" }],
    awardedVendorId: "v2",
  };
  const sanitized = sanitizeRfqForVendor(rfq, "v1");
  assert.deepEqual(
    sanitized.invitedVendors.map((iv) => iv.vendorId),
    ["v1"],
  );
  assert.equal(sanitized.quotations.length, 1);
  assert.equal(sanitized.quotations[0].vendorId, "v1");
  assert.equal(sanitized.negotiations.length, 0);
  assert.equal(sanitized.awardedVendorId, null);
});

test("sanitizeRfqForBuyer strips ranking amounts while sealed OPEN", () => {
  const rfq = {
    vendorSelectionMode: "SEALED",
    status: "OPEN",
    commercialUnsealedAt: null,
    bidRankings: [
      {
        vendorId: "v1",
        quotedAmount: 1000,
        rankPosition: 1,
        rankLabel: "L1",
      },
    ],
    quotations: [
      {
        vendorId: "v1",
        status: "SUBMITTED",
        totalAmount: 1000,
        lines: [{ unitPrice: 10 }],
      },
    ],
  };
  const sanitized = sanitizeRfqForBuyer(rfq);
  assert.equal(sanitized.bidRankings?.[0]?.quotedAmount, null);
  assert.equal(sanitized.bidRankings?.[0]?.rankPosition, null);
  assert.equal(sanitized.bidRankings?.[0]?.rankLabel, null);
});
