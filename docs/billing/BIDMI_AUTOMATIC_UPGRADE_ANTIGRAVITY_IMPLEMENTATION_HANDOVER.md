# BID MI — Automatic Paid Upgrade Implementation Handover

**Date:** 25 November 2026  
**Repository:** `J:\Iravya\Bidmi`  
**Status:** Local Execution & Reconciliation Infrastructure Implemented (Execution Gates Disabled by Default)

---

## 1. Priority-by-Priority Implementation Summary

### Priority 1 & 3 — Concrete PostgreSQL Repositories & Financial Finalization
- **File:** `backend/src/modules/billing/repositories/upgrade-financial-execution.repository.mts`
- **Implemented:**
  - `PostgresUpgradeExecutionJournalAdapter`: Concrete `UpgradeOperationJournal` backed by `PostgresUpgradeExecutionJournalRepository` and `billing_upgrade_execution_operations`.
  - `PostgresUpgradeCreditReservationAdapter`: Transaction-backed single-use credit reservation, consumption (`CONSUMED`), and release (`RELEASED`) in `billing_upgrade_credit_reservations`.
  - `PostgresUpgradeEntitlementActivationAdapter`: Atomic subscription `planPriceId` promotion in `organization_subscriptions` (disabled by default: `enabled = false`).
  - `PostgresUpgradeInvoiceAdapter`: Idempotent upgrade invoice intent persistence in `billing_upgrade_audit_events` (disabled by default: `enabled = false`).

### Priority 2 — Replacement Subscription Coordinator
- **File:** `backend/src/modules/billing/services/replacement-upgrade-coordinator.service.mts`
- **Implemented:**
  - `ReplacementUpgradeCoordinatorService`: Orchestrates the 15-step replacement-subscription lifecycle using `PostgresUpgradeExecutionJournalRepository`, lease fencing (`claimLease`, `releaseLease`), and durable provider-step intents (`REPLACEMENT_SUBSCRIPTION`, `REPLACEMENT_AUTHORIZATION`, `OLD_SUBSCRIPTION_CANCELLATION`).
  - Routes ambiguous failures to `RECONCILIATION_REQUIRED` without blindly retrying.
  - Disabled by default (`enabled = false`).

### Priority 4 — Reconciliation Worker
- **File:** `backend/src/modules/billing/services/upgrade-reconciliation.worker.mts`
- **Implemented:**
  - `UpgradeReconciliationWorker`: Scans recoverable operations via `listRecoverable()`, acquires lease fencing via `claimLease()`, and performs read-only `fetchSubscription()` reconciliation.
  - Never blindly redispatches an ambiguous provider mutation; external worker dispatch is disabled by default (`enabled = false`).

### Priority 5 — Payment Evidence Ingestion & Persistence
- **File:** `backend/src/modules/billing/services/source-payment-evidence-resolver.mts`
- **Implemented:**
  - `SourcePaymentEvidenceResolver` & `PostgresSourcePaymentEvidenceQueryPort`: Verifies tenant ownership, `SUCCEEDED` + `captured` + `method === 'card'`, provider-confirmed billing period, partial/full refunds, disputes, and prevents duplicate credit consumption.
  - **Fail-Closed Capture Time:** Never substitutes `created_at` or `new Date()` for `captured_at` when exact capture time is missing.

### Priority 6 & 7 — Buyer Frontend & Authenticated API Integration
- **Files:** `frontend/src/views/Buyer/Billing/components/ConnectedAutomaticUpgradeReview.jsx`, `frontend/src/views/Buyer/Billing/components/AutomaticUpgradeReview.jsx`, `backend/src/modules/billing/api/routes.mts`, `backend/src/modules/billing/api/controller.mts`
- **Status:** Wired behind `isUpgradeDemonstrationApiEnabled()` and `getAutomaticUpgradeAvailability()`. Production and unapproved environments expose zero active payment actions.

---

## 2. Priority 8 — Exact Provider Experiment Authorization Request

- **Merchant Account:** `acc_Tp05sgGeg7h56k` (requires dashboard/token confirmation; `GET /v1/accounts/acc_Tp05sgGeg7h56k` returns HTTP `401` for standard merchant keys).
- **Existing Verified Test Mode Plans:**
  - Basic Monthly: `plan_Tvc4oiPXLmRGAv` (₹11,800 / month)
  - Business Monthly: `plan_Tvc97TN170jln4` (₹23,600 / month)
- **Proposed Low-Value Synthetic Plans (if ₹100 / ₹200 plans are preferred):**
  - `QA Basic Monthly`: ₹100 / month (`10000` paise), `1` plan creation operation.
  - `QA Business Monthly`: ₹200 / month (`20000` paise), `1` plan creation operation.
- **Experiment Scope:**
  - `1` disposable subscription creation, `1` test card authorization, `1` upgrade/replacement operation, `1` cancellation/cleanup operation.
  - Maximum simulated debit: ₹200 (low-value) or ₹23,600 (existing catalog).
  - Maximum refund/credit exposure: ₹0 real funds (Test Mode only).

---

## 3. Final Verification Evidence & Technical Verdict

- **Backend Full Isolated Suite (`cd backend; npm test`):** **524 passed, 0 failed, 0 skipped** (116 migrations applied cleanly on ephemeral PostgreSQL cluster).
- **Database-Backed Replacement Integration (`replacement-upgrade-coordinator.integration.test.mts`):** Passed end-to-end against PostgreSQL (credit reservation/consumption, replacement subscription, mandate verification, old subscription cancellation, atomic `planPriceId` entitlement activation, invoice intent, cancellation failure -> `RECONCILIATION_REQUIRED`, and `UpgradeReconciliationWorker` recovery).
- **Authenticated Browser Suite (`automatic-upgrade-demo`):** **1 passed, 0 failed** (49.9s).
- **Backend Typecheck / Build / Prisma Validate:** Passed (0 errors).
- **Frontend Lint / Build:** Passed (0 errors).

### Remaining Mocked Ports & Blockers

1. **External Razorpay Writes:** `RazorpayUpgradeAdapter`, `ReplacementUpgradeCoordinatorService`, `UpgradeReconciliationWorker`, `PostgresUpgradeEntitlementActivationAdapter`, and `PostgresUpgradeInvoiceAdapter` remain disabled by default (`enabled = false`).
2. **Finance / Tax / Legal Approval:** Pending formal sign-off on GST treatment, rounding, and credit-note handling.
3. **Annual Card Recurring Limit (₹200,000):** Business Annual (₹283,200) and Enterprise Annual (₹424,800) remain blocked for automatic card-recurring upgrades.

**Technical Verdict:** **GO for Codex Final Independent Audit** (all local implementation, PostgreSQL repositories, coordinator, reconciliation worker, and isolated tests are complete; chargeable execution remains safely disabled).
