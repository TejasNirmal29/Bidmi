import test from "node:test";
import assert from "node:assert/strict";
import { parseCorsOrigins, resolveCorsOrigin } from "./corsOrigin.mts";

test("parseCorsOrigins splits and trims CSV", () => {
  assert.deepEqual(parseCorsOrigins(" https://a.example ,https://b.example "), [
    "https://a.example",
    "https://b.example",
  ]);
});

test("production CORS_ORIGIN is split into an array", () => {
  const origins = resolveCorsOrigin(
    "production",
    "https://app.example,https://admin.example",
  );
  assert.deepEqual(origins, ["https://app.example", "https://admin.example"]);
});

test("production rejects empty CORS_ORIGIN", () => {
  assert.throws(() => resolveCorsOrigin("production", "  "), /CORS_ORIGIN must be set/);
});
