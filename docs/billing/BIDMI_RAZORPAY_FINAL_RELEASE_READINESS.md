# BID MI — Razorpay Automatic Upgrade Final Release Readiness Report

**Date:** 2026-11-28  
**Scope:** All six same-interval upward plan transitions (`BASIC → BUSINESS`, `BASIC → ENTERPRISE`, `BUSINESS → ENTERPRISE` across `MONTH` and `YEAR`), financial integrity, security guards, durable recovery, and External Test Mode readiness.  
**Safety Boundary:** Zero external Razorpay requests, zero real payments, zero refunds, zero production database or deployment changes.

---

## 1. Confirmed Defects & Security Fixes Applied

| # | Defect | Fix Applied | Verification |
|---|---|---|---|
| 1 | **Execution strategy bypass risk (`begin()` & `cancelAndFinalize()`)**: Annual path in `razorpay-adapter-mock-upgrade.service.mts` previously gated on `Number(request.totalCount) === 0` in `begin()` and `!op.replacementSubscriptionId` in `cancelAndFinalize()`, which could allow a corrupted or incomplete monthly (`AFTER_MANDATE`) operation with `replacementSubscriptionId === null` to bypass mandatory mandate authorization or source cancellation. | Added explicit `collectionStrategy === "ONE_RAZORPAY_DIFFERENTIAL_ORDER_END_OF_TERM"` guard in both `begin()` and `cancelAndFinalize()`. Monthly (`AFTER_MANDATE`) operations with `remainingCycles === 0` or `replacementSubscriptionId === null` now throw `409 MONTHLY_OPERATION_MISSING_REPLACEMENT_SUBSCRIPTION` before any provider mutation. | Verified by new integration test `collectionStrategy bypass guard rejects monthly operation with null replacementSubscriptionId` (409, zero provider mutations). |
| 2 | **Permissive `processInvoiceOutbox()` status guard**: `synthetic-upgrade-vertical-slice.service.mts` allowed `status IN ('SOURCE_CANCELLED','PAYMENT_CAPTURED','ACCEPTED')` when marking operations `COMPLETED` after invoice processing, which could allow an `ACCEPTED` operation with no captured payment to be finalized. | Removed `'ACCEPTED'` from the status guard; only `'SOURCE_CANCELLED'` and `'PAYMENT_CAPTURED'` may transition to `'COMPLETED'` via `processInvoiceOutbox()`. | Verified by new integration test `processInvoiceOutbox ACCEPTED guard does not complete an ACCEPTED operation with no payment`. |
| 3 | **TOTP 30-second boundary flake in `first-super-admin-bootstrap.integration.test.mts`**: `node --test` previously reported `550/552` (`fail: 2`, counting both the subtest and its parent test) due to `Date.now()` crossing a 30s TOTP epoch boundary between `generateSync()` and `MfaService.confirmSetup()`. | Froze `Date` in that subtest using `subT.mock.timers.enable({ apis: ["Date"], now: 1_700_000_015_000 })` (with `reset()` in `finally`). Production TOTP window and auth security were not weakened. | Verified by full backend regression (`552/552 passed`, exit code 0). |

---

## 2. Verification & Regression Results

| Check | Command | Result |
|---|---|---|
| Backend Full Regression | `npm --prefix backend test` | **552/552 PASSED** (0 failed, 0 skipped, exit code 0) |
| Backend Typecheck | `npm --prefix backend run typecheck` | **PASSED** (exit code 0) |
| Backend Build | `npm --prefix backend run build` | **PASSED** (exit code 0, esbuild bundle) |
| Prisma Schema Validation | `cd backend; npx prisma validate` | **PASSED** (exit code 0, 118 migrations) |
| Frontend Lint | `npm --prefix frontend run lint` | **PASSED** (exit code 0) |
| Frontend Build | `npm --prefix frontend run build` | **PASSED** (exit code 0, built in 2.37s) |
| Dedicated Connected Browser Runner | `$env:BIDMI_PHASE31_ONLY_GROUP='razorpay-mock-upgrade-workflow'; node backend/test/run-phase31-authenticated-browser.mjs` | **PASSED** (exit code 0): HTTP **9/9**, Playwright **13/13** (`PHASE31_PLAYWRIGHT_TOTALS {"passed":13,"failed":0,"skipped":0}`), Provider mutations `{"subscriptionCreate":6,"mandateAuthorization":6,"orderCreate":12,"differentialCapture":12,"cancellation":6}`, all 12 browser operations `COMPLETED` with `historicalInvoiceHashUnchanged: true`. |

---

## 3. Invoice Outbox & Financial Prerequisite Verification

- `processInvoiceOutbox()` in `synthetic-upgrade-vertical-slice.service.mts` only marks an operation `COMPLETED` when `status IN ('SOURCE_CANCELLED', 'PAYMENT_CAPTURED')` and `invoiceId = $3`.
- It cannot independently authorize a replacement subscription, cancel a source subscription, consume credit reservations, or promote `organization_subscriptions.planPriceId`. Those mutations occur exclusively inside `PostgresUpgradeFinancialFinalizationService.finalize()` after provider verification and fencing-generation checks.
- Confirmed by `processInvoiceOutbox ACCEPTED guard does not complete an ACCEPTED operation with no payment`.

---

## 4. External Test Mode Experiment Plan (Design Only — Not Executed)

> [!IMPORTANT]
> No external Razorpay Test Mode requests have been executed. This plan documents the prerequisites and safety controls required before any future Test Mode validation.

1. **Required Credentials & Environment:**
   - `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` (Razorpay Test Mode keys only, never Live).
   - `BILLING_MODE=test`, `BILLING_PROVIDER_MODE=razorpay_test`, `BIDMI_RAZORPAY_ADAPTER_MOCK_ENABLED=false`.
2. **Merchant Capability & Plan Prerequisites:**
   - Razorpay Test Mode account with Subscriptions API and Orders API enabled.
   - Pre-created Razorpay Test Mode `plan_id`s mapped in `plan_prices.razorpayPlanId` for `BASIC`, `BUSINESS`, and `ENTERPRISE` (`MONTH` and `YEAR`).
3. **Maximum Financial Exposure:**
   - Single differential Order at minimum denomination (Test Mode virtual UPI/card, zero real funds).
4. **Cleanup & Stop Conditions:**
   - Cancel any created Test Mode replacement subscriptions immediately after verification via `POST /v1/subscriptions/:id/cancel`.
   - Stop immediately on any unexpected full-price collection, webhook signature mismatch, or live-key detection.
5. **Required Approvals:**
   - Finance, Product, Tax/GST invoicing, and Legal sign-off before enabling `ONE_RAZORPAY_DIFFERENTIAL_ORDER_END_OF_TERM` or `RAZORPAY_ADAPTER_MOCK` outside disposable test clusters.

---

## 5. GO / NO-GO Decisions

| Target Environment | Decision | Rationale |
|---|---|---|
| **Local Disposable Mock (`RAZORPAY_ADAPTER_MOCK`)** | **GO** | 552/552 backend tests, 9/9 HTTP integration scenarios, 13/13 Playwright browser scenarios, and all security guards verified. |
| **External Razorpay Test Mode** | **PENDING** | Requires Finance/Product/Tax/Legal approvals and Test Mode `plan_id` provisioning per Section 4. |
| **Production** | **NO-GO** | Mock-only execution guards remain enforced; production rollout requires separate live-adapter certification and legal/tax invoice approval. |
