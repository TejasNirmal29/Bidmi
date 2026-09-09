/**
 * AUTHZ inventory (BIDMI-AUTHZ-1) — privilege mutators vs tokenVersion bump.
 *
 * WONTFIX: do not reload full User on every access-token request.
 * Revocation is bump-on-mutation + authenticateAccessToken tokenVersion check.
 *
 * PASS paths (grep-backed):
 * - auth/repository deactivateBuyerTeamMember — isActive false + bump + sessions
 * - auth/repository updateBuyerPermission — buyerPermission + bump + sessions
 * - auth/service updateBuyerTeamMember — bump + sessions when permission changes
 * - auth/repository applyPasswordReset — bump + sessions
 * - auth/service logout / changePassword paths — bump + sessions
 * - vendor.repository deactivate — member isActive false + bump + sessions
 * - platform suspendOrganization / softDeleteOrganization — org-wide bump + sessions
 * - platform updateOperator — bump when isActive flips false
 *
 * Creates (invite buyer/vendor, createOperator) set isActive true on new users —
 * no prior sessions; N/A for revocation.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));

test("auth-token documents bump-on-mutation invariant", () => {
  const src = readFileSync(join(here, "auth-token.mts"), "utf8");
  assert.match(src, /privilege mutations/i);
  assert.match(src, /tokenVersion/);
});

test("updateBuyerPermission bumps tokenVersion in the same write path", () => {
  const src = readFileSync(
    join(here, "../modules/auth/repository.mts"),
    "utf8",
  );
  const fnStart = src.indexOf("async updateBuyerPermission");
  assert.ok(fnStart >= 0);
  const slice = src.slice(fnStart, fnStart + 800);
  assert.match(slice, /tokenVersion:\s*\{\s*increment:\s*1\s*\}/);
  assert.match(slice, /userSession\.deleteMany/);
});

test("deactivateBuyerTeamMember bumps tokenVersion with isActive false", () => {
  const src = readFileSync(
    join(here, "../modules/auth/repository.mts"),
    "utf8",
  );
  const fnStart = src.indexOf("async deactivateBuyerTeamMember");
  const slice = src.slice(fnStart, fnStart + 600);
  assert.match(slice, /isActive:\s*false/);
  assert.match(slice, /tokenVersion:\s*\{\s*increment:\s*1\s*\}/);
});
