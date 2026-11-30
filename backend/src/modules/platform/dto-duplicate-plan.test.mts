import { test } from "node:test";
import assert from "node:assert/strict";
import { DuplicatePlanDto } from "./dto.mts";

test("DuplicatePlanDto validates valid payload", () => {
  const result = DuplicatePlanDto.safeParse({
    newCode: "BUSINESS_COPY",
    newName: "Business Plan (Copy)",
    description: "Duplicated copy of business plan",
  });
  assert.equal(result.success, true);
});

test("DuplicatePlanDto enforces uppercase alphanumeric code and character rules", () => {
  const invalidLower = DuplicatePlanDto.safeParse({
    newCode: "business_copy",
    newName: "Business Copy",
  });
  // Should transform/succeed because zod planCodeSchema trims and upperCases
  assert.equal(invalidLower.success, true);
  if (invalidLower.success) {
    assert.equal(invalidLower.data.newCode, "BUSINESS_COPY");
  }

  const invalidChars = DuplicatePlanDto.safeParse({
    newCode: "INVALID CODE WITH SPACES!",
    newName: "Invalid",
  });
  assert.equal(invalidChars.success, false);
});

test("DuplicatePlanDto rejects missing newName or empty strings", () => {
  const missingName = DuplicatePlanDto.safeParse({
    newCode: "PLAN_COPY",
    newName: " ",
  });
  assert.equal(missingName.success, false);
});
