import test from "node:test";
import assert from "node:assert/strict";
import { assertMailAddressHeaders } from "./mail-address-guard.mts";

test("mail address guard accepts normal recipient headers", () => {
  assert.doesNotThrow(() =>
    assertMailAddressHeaders({
      from: { name: "Bidmi", address: "noreply@example.com" },
      to: "buyer@example.com",
      cc: [{ name: "Vendor Contact", address: "vendor@example.com" }],
    }),
  );
});

test("mail address guard rejects oversized raw recipient strings", () => {
  assert.throws(
    () => assertMailAddressHeaders({ to: `${"x".repeat(1025)}@example.com` }),
    /Email address details are invalid/,
  );
});

test("mail address guard rejects oversized display names", () => {
  assert.throws(
    () =>
      assertMailAddressHeaders({
        to: { name: "x".repeat(1025), address: "buyer@example.com" },
      }),
    /Email address details are invalid/,
  );
});

test("mail address guard bounds recipient count and aggregate header size", () => {
  assert.throws(
    () => assertMailAddressHeaders({ to: Array.from({ length: 101 }, () => "a@b.co") }),
    /Email address details are invalid/,
  );
  assert.throws(
    () =>
      assertMailAddressHeaders({
        to: ["a".repeat(1024), "b".repeat(1024), "c".repeat(1024), "d".repeat(1024), "e"],
      }),
    /Email address details are invalid/,
  );
});
