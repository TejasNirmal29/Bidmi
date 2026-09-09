# Follow-up tickets (post soft-delete hardening audit)

Scoped audit reassessed 2026-09-07. Soft-delete/session-revoke/cron-filter work stays shippable; residual findings tracked below.

---

## BIDMI-AUTHZ-1 — TokenVersion bump completeness for authz mutations

**Status:** Done  
**Priority:** Medium  
**Type:** Security / correctness hygiene  
**Do not do:** Reload full user state on every access-token request.

### Done
- Inventory + regression assertions in `backend/src/lib/authz-token-version.test.mts`
- Invariant comment on `authenticateAccessToken` (`auth-token.mts`)
- `updateBuyerPermission` now bumps `tokenVersion` + clears sessions in-repo (same path as deactivate)
- Confirmed PASS: buyer deactivate, permission change, vendor deactivate, org suspend/soft-delete, platform operator deactivate, password reset

### WONTFIX
Per-request `findUnique` of User on every authenticated request.

---

## BIDMI-ORG-SLUG-1 — Soft-delete slug occupancy

**Status:** Done (Option A)  
**Priority:** High (product/ops)

### Done
- Soft-delete renames slug to `{slug}-deleted-{first8HexOfOrgId}`
- Restore reclaims original slug when free
- Create returns actionable 409 if a soft-deleted row somehow still holds the slug
- Tests in `org-soft-delete.test.mts`; docs in `SAAS_TENANCY` §7

---

## BIDMI-OPS-1 — Confirm NODE_ENV=production on deployed API

**Status:** Open (ops smoke — no code change)  
**Priority:** Low / smoke

### Acceptance
1. On live/staging API container: confirm `NODE_ENV` is `production` or `staging`.
2. Note result in deploy runbook or PR comment.

---

## BIDMI-TENANT-1 — Child-model parent-org predicates + isolation tests

**Status:** Done (request-path children)  
**Priority:** High

### Done
- `bid-ranking/repository` — parent RFQ org assert / `rfq: { organizationId }` + tests
- `price-revision` create — RFQ org pre-check (reads already scoped)
- `negotiation` sendMessage / close — parent org check + tests
- `purchase-order` documents — parent PO org predicates
- `quotation` findActiveDocumentByType / addDocument — org scoped
- `rfq` attachments, `replaceLineItems`, `closeTimer` — org scoped

### Residual
Nested writes inside RFQ/PO update transactions that already load the parent under ALS remain caller-gated; Postgres RLS stays deferred.

---

## BIDMI-CI-1 — `prisma generate` in CI test job

**Status:** Done  
**Priority:** Medium

### Done
`.github/workflows/deploy.yml` backend test job runs `npx prisma generate` before typecheck/test (drift hygiene).

---

## BIDMI-SHUTDOWN-1 — Await in-flight cron before `shutdownDb`

**Status:** Done  
**Priority:** Medium

### Done
- `waitForBiddingTimerJobIdle` / `waitForPriceRevisionExpiryJobIdle` (3s timeout each)
- `handleGracefulShutdown` awaits idle after stop, before closing DB (still inside 8s force-exit)

---

## Suggested remaining ops

1. BIDMI-OPS-1 smoke on deployed container  
2. Orphan dry-run SQL before actor-FK migrate on staging/prod (see SAAS_TENANCY §7)
