import test from "node:test";
import assert from "node:assert/strict";
import { CreateRequestDto, PlatformAssignSourcingDto, PlatformCatalogItemsQueryDto, PlatformCatalogListQueryDto, PlatformRequestListQueryDto, RequestListQueryDto, VendorSubmitSourcingQuoteDto } from "./validation.mts";

const validRequest = {
  title: "Office chairs",
  industry: "Real Estate",
  deliveryLocation: [
    "Iravya delivery details",
    "Company / site: Main office",
    "Contact person: Asha Rao",
    "Phone: +91 98765 43210",
    "Street address: 12 Market Road",
    "City: Pune",
    "State: Maharashtra",
    "PIN code: 411001",
  ].join("\n"),
  items: [{ category: "Furniture", itemName: "Office chair", quantity: 2, unit: "Nos" }],
};

test("service request validation accepts a complete Indian delivery address", () => {
  assert.equal(CreateRequestDto.safeParse(validRequest).success, true);
});

test("service request validation rejects missing contact details and malformed PIN codes", () => {
  const missingContact = { ...validRequest, deliveryLocation: validRequest.deliveryLocation.replace("Contact person: Asha Rao\n", "") };
  const badPin = { ...validRequest, deliveryLocation: validRequest.deliveryLocation.replace("411001", "41A001") };
  assert.equal(CreateRequestDto.safeParse(missingContact).success, false);
  assert.equal(CreateRequestDto.safeParse(badPin).success, false);
});

test("platform request filters cannot query buyer-only workflow states", () => {
  assert.equal(PlatformRequestListQueryDto.safeParse({ status: "DRAFT" }).success, false);
  assert.equal(PlatformRequestListQueryDto.safeParse({ status: "PENDING_APPROVAL" }).success, false);
  assert.equal(PlatformRequestListQueryDto.safeParse({ status: "SENT_TO_RIPL" }).success, true);
  assert.equal(RequestListQueryDto.safeParse({ status: "DRAFT" }).success, true);
});

test("platform request list validates server-side paging and search", () => {
  assert.deepEqual(
    PlatformRequestListQueryDto.parse({ page: "2", limit: "50", search: "  Acme  " }),
    { page: 2, limit: 50, search: "Acme" },
  );
  assert.deepEqual(PlatformRequestListQueryDto.parse({}), {
    page: 1,
    limit: 20,
  });
  assert.equal(PlatformRequestListQueryDto.safeParse({ limit: "101" }).success, false);
  assert.equal(PlatformRequestListQueryDto.safeParse({ search: "x".repeat(201) }).success, false);
});

test("item vendor assignments reject duplicate identities", () => {
  const vendorId = "550e8400-e29b-41d4-a716-446655440000";
  assert.equal(PlatformAssignSourcingDto.safeParse({ vendorIds: [vendorId] }).success, true);
  assert.equal(PlatformAssignSourcingDto.safeParse({ vendorIds: [vendorId, vendorId] }).success, false);
});

test("vendor item quotations validate positive price, currency and item details", () => {
  const valid = { unitPrice: 125.5, quantityOffered: 2, discountAmount: 0, shippingAmount: 25, currency: "inr", productDetails: "Compliant product" };
  assert.equal(VendorSubmitSourcingQuoteDto.safeParse(valid).success, true);
  assert.equal(VendorSubmitSourcingQuoteDto.safeParse({ ...valid, unitPrice: 0 }).success, false);
  assert.equal(VendorSubmitSourcingQuoteDto.safeParse({ ...valid, currency: "IN" }).success, false);
  assert.equal(VendorSubmitSourcingQuoteDto.safeParse({ ...valid, productDetails: " " }).success, false);
  assert.equal(VendorSubmitSourcingQuoteDto.safeParse({ ...valid, quantityOffered: 0 }).success, false);
  assert.equal(VendorSubmitSourcingQuoteDto.safeParse({ ...valid, discountAmount: 300 }).success, false);
  assert.equal(VendorSubmitSourcingQuoteDto.safeParse({ ...valid, gstPercent: 18 }).success, false);
});

test("catalog includeArchived query strings parse false and true explicitly", () => {
  assert.equal(PlatformCatalogListQueryDto.parse({ includeArchived: "false" }).includeArchived, false);
  assert.equal(PlatformCatalogListQueryDto.parse({ includeArchived: "true" }).includeArchived, true);
  assert.equal(PlatformCatalogItemsQueryDto.parse({ includeArchived: "false" }).includeArchived, false);
  assert.equal(PlatformCatalogItemsQueryDto.parse({ includeArchived: "true" }).includeArchived, true);
  assert.equal(PlatformCatalogListQueryDto.parse({}).includeArchived, false);
});
