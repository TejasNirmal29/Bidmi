# Phase 14 Remaining Blockers

## 1. Local startup configuration gate

`pwsh -NoProfile -File scripts/start-local.ps1` currently exits before starting services because `frontend/.env` exists. The exact error is:

```text
[BID MI local] frontend/.env exists; Vite local mode refuses unreviewed env files.
```

The file was not opened or changed. The startup helper currently prioritizes this fail-closed policy. A change to permit the file was rejected by automatic safety review because it could influence database/provider configuration and undermine test isolation. The services are consequently stopped. Resolution requires either an explicitly reviewed isolated frontend configuration or approval to use a reviewed environment-loading arrangement that demonstrably excludes database/provider secrets; do not simply remove the guard.

## 2. Commercial catalog approval

- A BASIC plan record is absent in the migrated test catalog.
- Prices, billing intervals, tax, trial eligibility/duration, quota matrix, and support promises are not fully approved in repository evidence.
- Paid checkout must remain blocked. No price, plan, tax policy, or legacy-customer mapping should be inferred from the public marketing page.
- Razorpay test mode and production mode remain disabled; no provider credentials or trusted payment evidence were used.

## 3. Incomplete route/accessibility coverage

The 4 passing authenticated browser cases establish core login/role boundaries and billing behavior, but do not cover all Phase 14 requested workflows. Remaining browser evidence is needed for full Buyer RFQs/vendor access, assigned Vendor RFQs and quotation flow, Iravya Vendor assigned request flows, complete Platform Admin organization/plan management, expired-session handling, and route-by-route accessibility/responsive form/table review. The local startup blocker currently prevents extending those tests against the app.

## 4. Nonzero Prisma schema diff

The diff reports ten existing SQL-owned/partial index changes. No diff SQL was applied. Continue preserving each invariant and review actual database index definitions before any schema reconciliation. Do not use `prisma db push` or generated drop SQL as a shortcut.

## 5. Procurement migration deployment safety

The Phase 13 populated rehearsal passed by detecting that the legacy Procurement migration removes webhook/outbox artifacts and alters request statuses in synthetic data, while backups restored successfully. Historical migration SQL is not to be rewritten or applied to shared environments as part of local readiness. Shared deployment requires a separately reviewed forward-safe remediation, backup/restore plan, and customer-impact approval.

## Safe boundaries already verified

- No production, staging, or development database migration or data modification occurred.
- No live Razorpay request or payment occurred.
- Existing plan assignments and legacy Procurement subscription data were not migrated or converted.
- Razorpay mode, checkout, webhook, and entitlement activation flags were disabled in the isolated app run.
