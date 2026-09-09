import test from "node:test";
import assert from "node:assert/strict";
import { AppError } from "@/middlewares/error.middleware.mts";
import { assertBuyerCanWrite } from "./guards.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";

function actor(permission: JWTPayload["buyerPermission"]): JWTPayload {
  return {
    sub: "u1",
    email: "a@b.c",
    name: "A",
    actorType: "BUYER",
    role: "BUYER",
    buyerPermission: permission,
    tokenVersion: 1,
    isSystemAdmin: permission === "PROCUREMENT_ADMIN",
    sessionId: "s1",
    organizationId: "org1",
    planCode: "PRO",
    features: null,
  };
}

test("assertBuyerCanWrite blocks VIEWER with view-only copy", () => {
  assert.throws(
    () => assertBuyerCanWrite(actor("VIEWER")),
    (err: unknown) =>
      err instanceof AppError &&
      err.statusCode === 403 &&
      err.message === "You have view-only access",
  );
});

test("assertBuyerCanWrite allows staff and admin", () => {
  assert.doesNotThrow(() => assertBuyerCanWrite(actor("PROCUREMENT_STAFF")));
  assert.doesNotThrow(() => assertBuyerCanWrite(actor("PROCUREMENT_ADMIN")));
});
