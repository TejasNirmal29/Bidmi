import assert from "node:assert/strict";
import test from "node:test";
import { UpdatePoBrandingDto } from "./dto.mts";

test("organization profile accepts optional company type and billing email", () => {
  const result = UpdatePoBrandingDto.safeParse({
    companyType: "Private Limited",
    billingEmail: "accounts@example.test",
  });
  assert.equal(result.success, true);
});

test("organization profile rejects malformed billing email and accepts clearing it", () => {
  assert.equal(UpdatePoBrandingDto.safeParse({ billingEmail: "not-an-email" }).success, false);
  assert.equal(UpdatePoBrandingDto.safeParse({ billingEmail: null }).success, true);
  assert.equal(UpdatePoBrandingDto.safeParse({ billingEmail: "" }).success, false);
});
