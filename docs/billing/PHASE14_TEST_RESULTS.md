# Phase 14 Test Results

Tests were run only against the isolated Phase 14 PostgreSQL cluster or as local static/build checks. No live Razorpay, production, staging, or shared development database was used.

## Passed

| Check | Result | Evidence/notes |
|---|---|---|
| Prisma schema validation | PASS | `npx prisma validate` using explicit isolated test configuration. |
| Prisma migrations | PASS | All 80 migrations deployed on the new Phase 14 disposable database; migration status later showed no pending migration. Existing development `bidmi_dev` was not migrated. |
| Backend TypeScript | PASS | `npm run typecheck` passed after correcting the optional numeric listen-port overload. |
| Backend build | PASS | `npm run build` passed. |
| Frontend lint | PASS | `npm run lint` passed. |
| Frontend production build | PASS | `npm run build` passed; Vite emitted a config-loader warning about `__dirname`, not a build error. |
| Full backend suite | PASS (rerun this turn) | `npm test`: 178 passed, 0 failed, 0 skipped. The runner initialized a fresh loopback PostgreSQL cluster, applied all 80 migrations, ran tests, and stopped that temporary server. |
| Billing release gate | PASS (rerun this turn) | `npm run test:release-gate`: 6 passed. |
| Isolation policy | PASS (rerun this turn) | `npm run test:isolation-policy`: 5 passed. |
| Migration safety audit | PASS (rerun this turn) | `npm run test:migrations:safety-audit`: 3 passed. Confirms the Procurement destructive migration does not rewrite Core billing and legacy subscription records remain part of the reviewed preservation path. |
| Populated migration rehearsal | PASS | Phase 13 evidence artifact `PHASE13_MIGRATION_REHEARSAL_EVIDENCE_phase13-bb719a3e-d998-4fb3-ab96-5e6b629a3da2.json`: 24/24 distinct scenarios passed, including separate SPEND exact-predecessor and injected-index-drift cases. Each recorded backup and separate restore integrity verification. This supersedes the older closure markdown that still says incomplete. |
| Authenticated browser E2E | PASS, focused | `phase14-authenticated-local.spec.js`: 4/4 passed against actual local frontend/backend/database and real authentication. Covered synthetic Buyer, Vendor, Iravya Vendor, and Platform Admin access; Buyer billing view and plan, blocked checkout, no Razorpay request, repeated Procurement GET without visible state change, responsive overflow at 375/768/1024/1440 widths, billing permissions, foreign provider-operation access denial, MFA enrollment through supported flow, and logout/session behavior. |
| Local service smoke | PASS, prior run | Backend health endpoint and frontend route returned success/HTTP 200 while the isolated application was running. Processes were then stopped. |
| Startup/stop helper parsing | PASS | Both PowerShell scripts parse. Startup execution itself is currently blocked by the guard described below. |

## Migration rehearsal count

The count is **24 scenarios across 23 migration directories**. `20260903140000_spend_unique_dedupe` has two required scenarios: `spend-dedupe-exact-predecessor` and `spend-dedupe-index-drift-injection`. Scenario IDs and results are in the Phase 13 evidence JSON. The rehearsal detects destructive effects in synthetic fixtures (including legacy Procurement webhook/outbox loss and request status changes) and verifies restoration from backups; it is not shared-environment deployment approval.

## Prisma diff

The migrated empty Phase 14 target was compared with the Prisma schema using a separate shadow database. The diff is nonzero and produces ten drop/recreate differences; no generated SQL was applied. Phase 13's schema-drift record classifies these as SQL-owned/partial indexes or equivalent Prisma normalization. Preserve them:

1. `budget_transactions_po_spend_unique` (partial SPEND/PO uniqueness).
2. `organization_subscriptions_one_current_per_org` (diff reports same-name removal/recreation; verify exact predicate before any future DDL).
3. `purchase_orders_one_active_live_root_per_rfq`.
4. `purchase_orders_one_open_revision_per_parent`.
5. `rfq_vendors_closing_reminder_pending_idx`.
6. `users_platform_email_key` (partial platform-email uniqueness).
7. `vendors_iravya_directory_categories_gin_idx`.
8. `vendors_organizationId_gstNumber_key` (partial uniqueness).
9. `vendors_organizationId_panNumber_key` (partial uniqueness).
10. `vendors_supplyCategories_gin_idx`.

The diff was not normalized to zero by dropping indexes. No schema repair or migration was applied after this comparison. The Phase 13 schema-drift document explicitly says these indexes are SQL-owned; inspect `pg_get_indexdef` on the target before proposing any change.

To repeat the authenticated Phase 14 browser suite after the local startup configuration is safely resolved, use the existing synthetic fixture manifest and real local services:

```powershell
cd J:\Iravya\Bidmi\frontend
$env:PLAYWRIGHT_NO_WEB_SERVER='1'
$env:PLAYWRIGHT_BASE_URL='http://127.0.0.1:5174'
$env:PHASE14_API_BASE='http://127.0.0.1:5000/api/v1'
$env:PHASE14_FIXTURE_FILE='J:\Iravya\Bidmi\.phase14-local\phase14-test-accounts.json'
npm run test:e2e -- phase14-authenticated-local.spec.js --workers=1
```

## Not fully covered / blocked

- Startup helper execution fails before starting services because `frontend/.env` exists. The automatic safety reviewer rejected removing the guard due potential environment contamination. No alternate path was used to bypass it.
- The focused 4-test E2E suite does not prove every Phase 14 route listed in the request (full RFQ/vendor work queues, all organization-management flows, expired-session matrix, accessibility checks, and every responsive form/table state). Those suites are not claimed as passed.
- The persisted Phase 14 cluster remains intact but stopped. No listener on 5000, 5174, or 55435 at report time.
- The test run intentionally has no approved Basic price/catalog mapping for checkout; checkout success cannot be tested without an approved price and provider test-mode gate.
