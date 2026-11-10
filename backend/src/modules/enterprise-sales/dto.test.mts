import assert from "node:assert/strict";
import test from "node:test";
import { CreateEnterpriseInquiryDto, EnterpriseInquiryStatusDto } from "./dto.mts";

test("Enterprise inquiry accepts bounded contact data and a UUID idempotency key", () => {
  const result = CreateEnterpriseInquiryDto.parse({
    idempotencyKey: "019ad3f0-a7e0-7000-8000-000000000001",
    organization: "Example Holdings",
    contactName: "Synthetic Contact",
    email: " SALES@EXAMPLE.TEST ",
    message: "We need a custom procurement workflow.",
  });
  assert.equal(result.email, "sales@example.test");
  assert.equal(result.phone, undefined);
});

test("Enterprise inquiry rejects oversized and unknown fields", () => {
  const base = { idempotencyKey: "019ad3f0-a7e0-7000-8000-000000000001", organization: "Example Holdings", contactName: "Synthetic Contact", email: "sales@example.test", message: "A sufficiently long message" };
  assert.equal(CreateEnterpriseInquiryDto.safeParse({ ...base, extra: "no" }).success, false);
  assert.equal(CreateEnterpriseInquiryDto.safeParse({ ...base, message: "short" }).success, false);
  assert.equal(CreateEnterpriseInquiryDto.safeParse({ ...base, email: "invalid" }).success, false);
});

test("Enterprise inquiry status endpoint only allows supported next states", () => {
  assert.equal(EnterpriseInquiryStatusDto.safeParse({ status: "CONTACTED" }).success, true);
  assert.equal(EnterpriseInquiryStatusDto.safeParse({ status: "NEW" }).success, false);
  assert.equal(EnterpriseInquiryStatusDto.safeParse({ status: "CONTRACTED" }).success, false);
});
