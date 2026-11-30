# Phase 3 Readiness (Updated after Phase 2C)

## Assessment

**Webhook transport foundation: conditionally ready for an approved Razorpay test-mode deployment rehearsal. Core checkout orchestration: implemented behind approval gates, but cannot execute with the current pending commercial policy and customer mapping. Procurement paid billing: not ready. Live billing: not authorized or enabled.**

Phase 2C adds a test-only, default-off webhook route mounted before JSON parsing, raw-byte signature verification, durable inbox persistence and worker processing, runtime persistence checks, and product ownership on provider operations. It does not enable or exercise Razorpay credentials, initiate a checkout, seed prices, convert legacy organizations, change Procurement access, or charge a payment.

## Gate checklist

| Gate | Status |
|---|---|
| Core state machine, idempotency and durable event inbox | Implemented and covered by unit/integration tests. |
| Explicit Core vs Procurement operation identity | Implemented for provider operations; old operations default to Core. |
| Test-mode webhook middleware and configuration gate | Implemented; disabled in current runtime and exercised with assembled Express tests. |
| Full app startup with approved test secrets and migrated target | Not exercised; requires approved test credentials/config and target environment. |
| Core checkout API/orchestration | Implemented as protected `POST /api/v1/billing/checkout`; requires an approved current price, mapped billing customer, full policy, explicit test approval, and test credentials. No frontend checkout UI. |
| Approved Core plan price and complete policy | Missing; checkout returns a policy gate before writes. |
| Procurement provider ownership, price, payment ledger and lifecycle | Missing by design; requires add-on commercial/product approvals. |
| Procurement commercial terms | Pending; see `ADDON_COMMERCIAL_DECISIONS.md`. |
| Production migration review for existing dirty Procurement migration | Blocked pending row-level data review, backup, retention confirmation and migration ownership approval. |
| Production/staging provider and deployment controls | Not inspected or verified. |
| Live payment activation | Explicitly out of scope and not enabled. |

## Safe next step

The code path for Core test-mode checkout is present, but external checkout rehearsal may begin only after the product owner approves a test price mapping and full commercial policy, billing customer ownership/mappings exist, the organization's administrator authorization is confirmed, test credentials are supplied through the deployment secret system, the exact test environment and approval reference are recorded, and the target schema is verified. The endpoint additionally requires `BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED=true`. First exercise in Razorpay test mode with controlled test entities; prove persisted Core ownership, duplicate/replay handling, authorization webhook activation, and absence of any Procurement mutation. Keep live provider mode disabled.

Before applying any migration chain to a populated environment, separately review `20261019130000_bidmi_owned_procurement` against that database’s affected rows, old callback/outbox table contents, backups, and retention requirements. Phase 3A reproduced its losses with synthetic populated data and rehearsed backup restoration; see `PHASE3A_MIGRATION_REVIEW.md`. Shared-environment deployment status and data remain unverified, so the migration is still blocked for populated targets.
