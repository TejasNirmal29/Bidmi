# BID MI — External Razorpay Test Mode Readiness

**Date:** 2026-11-28  
**Repository:** `J:\Iravya\Bidmi`  
**Status:** External Test Mode Wiring Implemented & Locally Verified (External Execution Disabled)

---

## 1. Implementation Changes

- Added [razorpay-external-test-upgrade.service.mts](file:///J:/Iravya/Bidmi/backend/src/modules/billing/services/razorpay-external-test-upgrade.service.mts):
  - `evaluateExternalTestExperimentGates()`: Enforces all 10 mandatory gates (`NODE_ENV !== "production"`, `BILLING_MODE === "test"`, `DISPOSABLE_POSTGRES_CLUSTER`, `BIDMI_RAZORPAY_EXTERNAL_TEST_EXPERIMENT_ENABLED === "true"`, `rzp_test_*` key + secret, verified `MERCHANT_ID`, approved `MANIFEST_REF`, non-expired `EXPIRES_AT`, non-empty org & plan allowlists, and valid positive integer exposure limits).
  - `DurableExternalTestExposureGuard`: Persists `subscriptions_created`, `orders_created`, and `committed_exposure_minor` in PostgreSQL (`billing_upgrade_external_test_counters`) under `SERIALIZABLE` isolation (`FOR UPDATE`) so counters survive backend restarts, concurrent requests, duplicate callbacks, browser refresh, and ambiguous provider responses.
  - `createExternalTestRazorpayUpgradeProvider()`: Composes `RazorpayHttpProvider` + `RazorpayReplacementUpgradeProvider` only when all 10 gates pass; returns `null` otherwise.
- Added [razorpay-external-test-upgrade.test.mts](file:///J:/Iravya/Bidmi/backend/src/modules/billing/services/razorpay-external-test-upgrade.test.mts) verifying all 10 gates fail closed (including `NODE_ENV=production`, `rzp_live_*`, expired manifest, and ordinary `BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED=true`).

---

## 2. Corrected Authorization Manifests

### Manifest A — Monthly Replacement Strategy (`ONE_RAZORPAY_DIFFERENTIAL_ORDER_AFTER_MANDATE`)
- **Scope:** Up to **2** disposable monthly plan creations (`BASIC` ₹100, `BUSINESS` ₹200), **2** subscription creations (1 source + 1 future-start replacement), **2** subscription authorization attempts, **1** differential Order creation, **1** differential Checkout attempt, **2** cancellation operations, **0** explicit refunds, **0** legal invoices.
- **Exposure Calculation (Test Mode Virtual Funds):**
  - Source subscription collection: **₹100**
  - Possible unexpected replacement collection: **₹200**
  - Differential Order collection: up to **₹100**
  - Source authorization allowance: up to **₹5**
  - Replacement authorization allowance: up to **₹5**
  - **Aggregate simulated debit ceiling:** **₹410** (`41000` paise)
  - **Separate Refund / Reversal / Internal Credit Exposure:** Refund = **₹0**; Reversal = up to **₹5** (auth token); Internal credit = prorated unused source credit in PostgreSQL only.

### Manifest B — Annual End-of-Term Strategy (`ONE_RAZORPAY_DIFFERENTIAL_ORDER_END_OF_TERM`)
- **Scope:** Up to **2** disposable annual plan creations (`BASIC` ₹1,000, `BUSINESS` ₹2,000), **1** source subscription creation, **1** source subscription authorization attempt, **0** replacement subscriptions, **0** replacement mandate authorizations, **1** differential Order creation, **1** differential Checkout attempt, at most **1** applicable cleanup cancellation (only if source subscription is still active/cancellable), **0** explicit refunds, **0** legal invoices.
- **Exposure Calculation (Test Mode Virtual Funds):**
  - Initial annual source collection: **₹1,000**
  - Differential Order collection: up to **₹1,000**
  - Source authorization allowance: up to **₹5**
  - **Aggregate simulated debit ceiling:** **₹2,005** (`200500` paise)
  - **Separate Refund / Reversal / Internal Credit Exposure:** Refund = **₹0**; Reversal = up to **₹5** (auth token); Internal credit = prorated unused annual source credit in PostgreSQL only.

---

## 3. Application-Enforced vs. Razorpay-Enforced Limits

- **Application-Enforced (`DurableExternalTestExposureGuard` + `evaluateExternalTestExperimentGates`):** Bounds outbound API dispatches (`maxSubscriptions`, `maxOrders`, `maxExposureMinor`), org/plan allowlists, manifest expiry, and `BILLING_MODE !== 'live'`. **Application counters cannot prevent provider-side recurring collections on already-created subscriptions.**
- **Razorpay-Enforced:** Test Mode virtual-only settlement (`rzp_test_*` key scope), Checkout signature & webhook HMAC verification, and actual subscription cycle billing.

---

## 4. Verification Results

- `npx tsx --test src/modules/billing/services/razorpay-external-test-upgrade.test.mts` — **PASSED** (exit code 0).
- `npm --prefix backend run build` — **PASSED** (exit code 0).
- `npm --prefix backend test` — **552/552 PASSED** (prior baseline, exit code 0).
- `node backend/test/run-phase31-authenticated-browser.mjs` (`razorpay-mock-upgrade-workflow`) — **9/9 HTTP + 13/13 Playwright PASSED** (exit code 0).

---

## 5. GO / NO-GO Verdicts

| Target | Verdict | Notes |
|---|---|---|
| **Local Disposable Mock** | **GO** | 552/552 backend, 9/9 HTTP, 13/13 Playwright verified. |
| **External Razorpay Test Mode** | **PENDING AUTHORIZATION** | Wiring & durable exposure guard implemented and locally verified; awaiting explicit approval of Manifest A (₹410 ceiling) and/or Manifest B (₹2,005 ceiling). |
| **Production** | **NO-GO** | Mock/test-only guards enforced; outstanding Finance/Product/Tax/Legal approvals required. |


---

## 6. Manifest A Preflight Authorization Form (Monthly Only; Manifest B Disabled)

- **Forward-Only Migration:** `backend/prisma/migrations/20261128120000_external_test_experiment_counters/migration.sql` (`billing_upgrade_external_test_counters` with `plans_created`, `subscriptions_created`, `authorizations_attempted`, `orders_created`, `checkouts_attempted`, `cancellations_created`, `committed_exposure_minor`, `updated_at`).
- **Manifest A Scope & Ceiling:** 2 plans (₹100, ₹200), 2 subscriptions, 2 auth attempts, 1 differential Order, 1 Checkout attempt, 2 cancellations, 0 explicit refunds, 0 legal invoices; **₹410** aggregate simulated debit ceiling.
- **Manifest B Status:** **DISABLED** for this first preflight.
- **Operator Actions Required Before Execution:**
  1. Confirm Razorpay Test Mode merchant account ID (`BIDMI_RAZORPAY_EXTERNAL_TEST_MERCHANT_ID`) with Subscriptions + Orders APIs enabled.
  2. Supply `rzp_test_*` `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` (`BILLING_MODE=test`).
  3. Set `BIDMI_RAZORPAY_EXTERNAL_TEST_EXPERIMENT_ENABLED=true`, `BIDMI_RAZORPAY_EXTERNAL_TEST_MANIFEST_REF=manifest-a-monthly-v1`, and a future `BIDMI_RAZORPAY_EXTERNAL_TEST_EXPIRES_AT`.
  4. Execute Buyer Test Checkout mandate authorization and differential Order payment, then verify cancellation of both Test Mode subscriptions.
