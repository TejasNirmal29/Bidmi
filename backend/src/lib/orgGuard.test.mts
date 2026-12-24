import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  activeOrganizationWhere,
  mergeActiveOrgWhere,
  assertOrganizationNotDeleted,
} from "@/lib/orgGuard.mts";
import { AppError } from "@/middlewares/error.middleware.mts";

describe("activeOrganizationWhere", () => {
  it("exports deletedAt null marker", () => {
    assert.deepEqual(activeOrganizationWhere, { deletedAt: null });
  });

  it("mergeActiveOrgWhere keeps id and adds deletedAt null", () => {
    assert.deepEqual(mergeActiveOrgWhere({ id: "abc", status: "ACTIVE" }), {
      id: "abc",
      status: "ACTIVE",
      deletedAt: null,
    });
  });

  it("assertOrganizationNotDeleted throws 404 (intentional; not 403)", () => {
    assert.throws(
      () => assertOrganizationNotDeleted({ deletedAt: new Date() }),
      (err: unknown) => err instanceof AppError && err.statusCode === 404,
    );
  });

  it("assertOrganizationNotDeleted allows live orgs", () => {
    assert.doesNotThrow(() =>
      assertOrganizationNotDeleted({ deletedAt: null }),
    );
  });
});
