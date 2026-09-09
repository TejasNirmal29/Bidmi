import test from "node:test";
import assert from "node:assert/strict";

import {
  generateBackupCodes,
  hashBackupCode,
  normalizeBackupCode,
} from "@/lib/mfa.mts";

test("normalizeBackupCode accepts hyphenated, plain, and spaced forms", () => {
  assert.equal(normalizeBackupCode("a1b2-c3d4"), "A1B2-C3D4");
  assert.equal(normalizeBackupCode("A1B2C3D4"), "A1B2-C3D4");
  assert.equal(normalizeBackupCode(" a1b2 c3d4 "), "A1B2-C3D4");
});

test("backup code hashes match across input formats", () => {
  const { plain, hashed } = generateBackupCodes();
  const sample = plain[0];
  assert.equal(hashed[0], hashBackupCode(sample));
  assert.equal(hashBackupCode(sample.replace("-", "")), hashed[0]);
  assert.equal(hashBackupCode(sample.toLowerCase()), hashed[0]);
});
