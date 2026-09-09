import test from "node:test";
import assert from "node:assert/strict";
import { StrongPasswordSchema } from "./reset-password.dto.mts";

test("StrongPasswordSchema matches reset-password complexity", () => {
  assert.equal(StrongPasswordSchema.safeParse("Short1!").success, false);
  assert.equal(StrongPasswordSchema.safeParse("nouppercase1!").success, false);
  assert.equal(StrongPasswordSchema.safeParse("NOLOWERCASE1!").success, false);
  assert.equal(StrongPasswordSchema.safeParse("NoNumber!!").success, false);
  assert.equal(StrongPasswordSchema.safeParse("NoSpecial12").success, false);
  assert.equal(StrongPasswordSchema.safeParse("ValidPass1!").success, true);
});
