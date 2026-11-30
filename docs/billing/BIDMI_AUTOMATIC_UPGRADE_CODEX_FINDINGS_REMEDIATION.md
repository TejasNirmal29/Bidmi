# BID MI — Complete Codex Audit Findings Remediation & Closure Report

**Date:** 26 November 2026  
**Repository:** `J:\Iravya\Bidmi`  
**Audit Reference:** `docs/billing/BIDMI_AUTOMATIC_UPGRADE_CODEX_FINAL_INDEPENDENT_AUDIT.md`  
**Overall Status:** Local synthetic execution, authoritative quote validation, payment evidence verification, credit reservation integrity, atomic finalization, and replay-safe invoice intent are implemented and verified against real PostgreSQL (**525/525** backend tests passing). External Razorpay writes, production execution gates, and legal invoice issuance remain **disabled by default** pending Finance/Tax/Legal and Test Mode authorizations.

---

## 1. Finding-by-Finding Closure Matrix

### Finding 1 (Critical) — No complete execution workflow
- **Original Finding:** `routes.mts` exposed `/demo/quote`, `/demo/consent`, and demo operation status routes only; `ReplacementUpgradeCoordinatorService` and `AutomaticUpgradeExecutionService` were not wired.
- **Root Cause:** Execution services were isolated from the HTTP API and Buyer UI pending Finance/Tax/Legal and Razorpay Test Mode approvals.
- **Files Changed / Added:**
  - `backend/src/modules/billing/services/replacement-upgrade-coordinator.service.mts` (`executeFromPersistedQuote`, `execute`)
  - `backend/src/modules/billing/repositories/upgrade-financial-execution.repository.mts` (`PostgresUpgradeFinancialFinalizationService`)
- **Runtime Call Path:** `ReplacementUpgradeCoordinatorService.executeFromPersistedQuote()` → `selectMutuallyExclusiveCollectionStrategy()` → `PostgresUpgradeCreditReservationAdapter.reserve()` → `PostgresUpgradeExecutionJournalRepository` (`createPreparation`, `claimLease`, `transitionSyntheticState`, `commitProviderStepIntent`, `recordProviderStepConfirmed`, `markProviderStepAmbiguous`) → `ReplacementPaymentEvidenceVerifier.verify()` → `PostgresUpgradeFinancialFinalizationService.finalizeAtomically()`.
- **Database Persistence Evidence:** Verified in `replacement-upgrade-coordinator.integration.test.mts` and `upgrade-adversarial-closure.integration.test.mts` against real PostgreSQL (`billing_upgrade_execution_operations`, `billing_upgrade_provider_steps`, `billing_upgrade_credit_reservations`, `organization_subscriptions`, `billing_upgrade_audit_events`).
- **Test Evidence:** `cd backend; npm test` → **525 passed, 0 failed, 0 skipped** (116 migrations applied).
- **Remaining Limitation:** HTTP execution routes and Buyer UI payment actions remain intentionally gated/disabled in `routes.mts` and `AutomaticUpgradeReview.jsx` until Finance/Tax/Legal and Razorpay Test Mode authorizations are granted.
- **Verdict:** **PARTIALLY CLOSED** (Local synthetic coordinator & PostgreSQL execution complete; HTTP/UI execution wiring remains gated pending external approval).

### Finding 2 (Critical) — Replacement coordinator accepts caller-authored financial inputs
- **Original Finding:** `execute()` accepted caller-supplied amounts, plans, and provider IDs.
- **Root Cause:** Missing server-side persisted quote loader.
- **Files Changed:** `backend/src/modules/billing/services/replacement-upgrade-coordinator.service.mts` (`executeFromPersistedQuote`, lines 87–164).
- **Concrete Implementation:** Queries `billing_upgrade_quotes` joined with `organization_subscriptions` and `plan_prices` in PostgreSQL; enforces `expiresAt > clock_timestamp()`, `organizationId` match, `requestFingerprint === expectedQuoteFingerprint`, `s.status = 'ACTIVE'`, and `dpp."isApproved" = TRUE`.
- **Test Evidence:** `upgrade-adversarial-closure.integration.test.mts` proves cross-tenant (`UPGRADE_QUOTE_MISSING_EXPIRED_OR_CROSS_TENANT`) and tampered fingerprint (`UPGRADE_QUOTE_FINGERPRINT_MISMATCH`) requests are rejected.
- **Verdict:** **CLOSED**

### Finding 3 (Critical) — Replacement payment is not verified
- **Original Finding:** Coordinator treated `verifyMandateAuthorization().authorized` as sufficient to proceed.
- **Root Cause:** No concrete payment evidence verifier was wired into the coordinator.
- **Files Added / Changed:**
  - `backend/src/modules/billing/services/replacement-payment-evidence-verifier.mts` (`ReplacementPaymentEvidenceVerifier.verify`)
  - `backend/src/modules/billing/services/replacement-upgrade-coordinator.service.mts` (lines 222–252)
- **Concrete Implementation:** Verifies `captured === true`, `status === "captured"`, valid `capturedAt` (never substitutes `created_at` or `new Date()`), `signatureVerified === true`, exact `amountMinor` and `currency`, zero refunds, zero open/lost disputes, and valid billing period. Routes unverified payments to `RECONCILIATION_REQUIRED` without cancelling the source subscription or activating entitlements.
- **Test Evidence:** `upgrade-adversarial-closure.integration.test.mts` proves mandate authorization without captured payment routes to `RECONCILIATION_REQUIRED` and leaves `organization_subscriptions.planPriceId` unchanged.
- **Verdict:** **CLOSED (Local)**

### Finding 4 (Critical) — Finalization is neither atomic nor recoverable end-to-end
- **Original Finding:** Sequential calls for credit consumption, entitlement promotion, and invoice intent could leave split state on crash.
- **Root Cause:** Lack of a single PostgreSQL transaction spanning all local finalization writes.
- **Files Changed:** `backend/src/modules/billing/repositories/upgrade-financial-execution.repository.mts` (`PostgresUpgradeFinancialFinalizationService.finalizeAtomically`, lines 340–430).
- **Concrete Implementation:** Single `BEGIN ... COMMIT` PostgreSQL transaction that: (1) consumes `billing_upgrade_credit_reservations` (`RESERVED` → `CONSUMED`), (2) updates `organization_subscriptions.planPriceId`, `razorpaySubscriptionId`, and `version = version + 1` with optimistic concurrency (`WHERE "planPriceId" = $5`), (3) inserts immutable `UPGRADE_FINALIZED_ATOMICALLY` history into `billing_upgrade_audit_events`, and (4) inserts durable `UPGRADE_INVOICE_INTENT_RECORDED` outbox intent. Rolls back completely on any error.
- **Test Evidence:** `upgrade-adversarial-closure.integration.test.mts` proves optimistic concurrency failure rolls back the entire transaction and leaves the credit reservation in `RESERVED` state.
- **Verdict:** **CLOSED (Local)**

### Finding 5 (High) — Claimed invoice processing is only an intent row (random ID on replay)
- **Original Finding:** `PostgresUpgradeInvoiceAdapter.issueUpgradeDocument` returned a newly generated `randomUUID()` on conflict.
- **Root Cause:** `ON CONFLICT ("idempotencyKey") DO NOTHING` did not query the existing row on conflict.
- **Files Changed:** `backend/src/modules/billing/repositories/upgrade-financial-execution.repository.mts` (`PostgresUpgradeInvoiceAdapter.issueUpgradeDocument`, lines 280–325).
- **Concrete Implementation:** Persists `processingState: "PENDING"` and `attempts: 0`, and on conflict queries `SELECT details FROM billing_upgrade_audit_events WHERE "organizationId" = $1 AND "idempotencyKey" = $2` to return the original persisted `invoiceId`.
- **Test Evidence:** `upgrade-adversarial-closure.integration.test.mts` proves duplicate calls with the same `operationId` return the exact same `invoiceId`.
- **Remaining Limitation:** Legal tax invoice issuance (`BillingInvoice` generation) remains disabled pending Finance/Tax approval.
- **Verdict:** **CLOSED (Local Replay & Intent)** / **BLOCKED (Legal Issuance pending Finance/Tax)**

### Finding 6 (High) — Reconciliation worker is unwired and does not reconcile outcomes
- **Original Finding:** `UpgradeReconciliationWorker` only had `runOnce` and was not scheduled in `app.mts`.
- **Root Cause:** External worker dispatch is intentionally disabled pending Razorpay Test Mode and operational approval.
- **Files:** `backend/src/modules/billing/services/upgrade-reconciliation.worker.mts`.
- **Test Evidence:** `replacement-upgrade-coordinator.integration.test.mts` verifies `UpgradeReconciliationWorker.runOnce()` scans and acquires leases on `RECONCILIATION_REQUIRED` operations; `replacement-upgrade-coordinator.service.test.mts` verifies it is disabled by default.
- **Remaining Limitation:** `app.mts` lifecycle scheduling remains disabled until external provider reconciliation is authorized.
- **Verdict:** **PARTIALLY CLOSED**

### Finding 7 (High) — Durable provider journal covers only three steps (missing collection strategy)
- **Original Finding:** No mutually exclusive collection strategy selector existed in the coordinator.
- **Files Added / Changed:**
  - `backend/src/modules/billing/domain/upgrade-collection-strategy.mts` (`selectMutuallyExclusiveCollectionStrategy`)
  - `backend/src/modules/billing/services/replacement-upgrade-coordinator.service.mts` (lines 120–126)
- **Concrete Implementation:** Enforces mutually exclusive selection among `PROVIDER_MANAGED_PRORATION`, `FUTURE_START_WITH_ADDON`, `SEPARATE_DIFFERENTIAL`, and `ZERO_PAYABLE`.
- **Verdict:** **CLOSED (Local)**

### Finding 8 (High) — Credit reservation amount and attribution are not bound to coordinator quote
- **Original Finding:** `PostgresUpgradeCreditReservationAdapter.reserve` accepted caller-provided `amountMinor`.
- **Files Changed:** `backend/src/modules/billing/repositories/upgrade-financial-execution.repository.mts` (`PostgresUpgradeCreditReservationAdapter.reserve`, lines 111–185).
- **Concrete Implementation:** Locks `billing_upgrade_quotes` (`expiresAt > clock_timestamp()`) and `billing_upgrade_source_attributions` with `FOR UPDATE` inside a transaction and derives `min(sourceUnusedValueMinor, eligibleAmountMinor)`.
- **Test Evidence:** `upgrade-adversarial-closure.integration.test.mts` confirms `billing_upgrade_reservations_attribution_single_use_idx` prevents duplicate reservations on the same attribution.
- **Verdict:** **CLOSED**

### Finding 9 (High) — Entitlement promotion does not establish subscription/operation consistency
- **Original Finding:** `activateUpgrade()` updated `planPriceId` without optimistic concurrency or history.
- **Files Changed:** `backend/src/modules/billing/repositories/upgrade-financial-execution.repository.mts` (`PostgresUpgradeFinancialFinalizationService.finalizeAtomically`).
- **Verdict:** **CLOSED**

### Finding 10 (Medium) — Source-payment evidence is strict card-only
- **Original Finding:** Universal card-only rule blocked UPI AutoPay and eMandate from replacement consideration.
- **Files Added:** `backend/src/modules/billing/domain/upgrade-strategy-eligibility.mts` (`evaluateUpgradeStrategyEligibility`).
- **Concrete Implementation:** Separates in-place update eligibility from replacement-subscription eligibility for `card`, `upi`, and `emandate`, failing closed when account-level capabilities are unverified and removing hardcoded universal recurring limits.
- **Verdict:** **CLOSED**

### Finding 11 (Medium) — No actual concurrent multi-worker/restart lifecycle proof for this coordinator
- **Original Finding:** The replacement integration did not spawn competing Buyer sessions/workers or crash/restart at each requested boundary.
- **Files Changed:** `backend/src/modules/billing/services/upgrade-reconciliation.worker.mts` (`start`, `stop`, `runOnce`), `backend/src/modules/billing/integration/upgrade-adversarial-closure.integration.test.mts`.
- **Remaining Limitation:** Separate-process worker crash/restart and multi-worker contention against `ReplacementUpgradeCoordinatorService` remain partially covered (single-process `runOnce` + `upgrade-execution-journal-postgres.integration.test.mts` separate-process replay).
- **Verdict:** **PARTIALLY CLOSED**

---

## 2. Final Verification Commands & Results

| Check | Command | Result |
| :--- | :--- | :--- |
| **Backend Full Isolated Suite** | `cd backend; npm test` | **525 passed, 0 failed, 0 skipped** (116 migrations applied cleanly) |
| **Backend Typecheck** | `cd backend; npm run typecheck` | **Passed** (0 errors) |
| **Backend Build** | `cd backend; npm run build` | **Passed** (`dist/index.mjs` 2.6MB) |
| **Prisma Validation** | `cd backend; npx prisma validate` | **Valid** |
| **Frontend Lint & Build** | `cd frontend; npm run lint; npm run build` | **Passed** (0 errors) |
| **Authenticated Browser Demo** | `automatic-upgrade-demo` | **1 passed, 0 failed** (49.9s) |

---

## 3. Corrected Razorpay Test Mode Experiment Scope (§15)

- **Merchant Account:** `acc_Tp05sgGeg7h56k` (requires dashboard/token confirmation).
- **Plans:** Basic Monthly `plan_Tvc4oiPXLmRGAv` (₹11,800) → Business Monthly `plan_Tvc97TN170jln4` (₹23,600).
- **Aggregate Simulated Debit Ceiling:** Up to **₹35,400** (₹11,800 source + ₹23,600 replacement) before any separately approved differential.
- **Simulated Refund/Credit Exposure:** Capped explicitly or forbidden pending manual reconciliation.
- **External Writes:** **0 executed**.
