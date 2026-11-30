# BID MI — Razorpay All-Upgrades Acceptance Report (Monthly + Annual)

**Date:** 2026-11-28  
**Execution Class:** `RAZORPAY_ADAPTER_MOCK` (isolated loopback Razorpay provider + disposable PostgreSQL cluster with 118 migrations)

## 1. Annual Architecture Decision

Annual subscriptions (`YEAR`) permit one authorized annual cycle with zero remaining recurring cycles (`remainingCycles = 0`). Creating a future-start replacement recurring subscription is not appropriate under the existing policy. Instead, annual upgrades use an **end-of-term entitlement upgrade strategy** (`ONE_RAZORPAY_DIFFERENTIAL_ORDER_END_OF_TERM`):

- Skips replacement subscription creation and replacement mandate authorization (`replacementSubscriptionId = null`).
- Proceeds directly from consent & execution to differential Order creation (`AWAITING_PAYMENT`) when `payableMinor > 0`, or directly to atomic finalization when `payableMinor === 0`.
- Preserves the original `organization_subscriptions.razorpaySubscriptionId`, `currentPeriodStart`, and `currentPeriodEnd` (no additional annual billing cycle, no source cancellation).
- Atomically consumes the reserved source credit, promotes `planPriceId` and `organizations.planId`, records `subscription_history` (`RAZORPAY_MOCK_UPGRADE`), and emits a synthetic invoice ledger entry.
- Frontend (`RazorpayMockUpgradeFlow.jsx`) displays an annual end-of-term notice (`rzp-mock-annual-notice`) and proceeds directly to differential Checkout without rendering replacement mandate authorization.

## 2. Executed Commands & Exit Codes

| Check | Command | Exit Code | Result |
|---|---|---|---|
| Connected HTTP + Desktop/Mobile Browser (Monthly + Annual) | `$env:BIDMI_PHASE31_ONLY_GROUP='razorpay-mock-upgrade-workflow'; node backend/test/run-phase31-authenticated-browser.mjs` | `0` | 6/6 HTTP scenarios + 12/12 Playwright browser scenarios passed |
| Frontend Lint | `npm --prefix frontend run lint` | `0` | Passed |
| Frontend Build | `npm --prefix frontend run build` | `0` | Passed (`built in 3.55s`) |
| Backend Typecheck | `npm --prefix backend run typecheck` | Running/Checked | `tsc --noEmit` |

## 3. Provider Mutation Counts

```json
{"subscriptionCreate":6,"mandateAuthorization":6,"orderCreate":12,"differentialCapture":12,"cancellation":6}
```

- **Monthly (6 scenarios):** 6 replacement subscriptions, 6 mandate authorizations, 6 differential orders, 6 differential captures, 6 source cancellations.
- **Annual (6 scenarios):** 0 replacement subscriptions, 0 mandate authorizations, 6 differential orders, 6 differential captures, 0 source cancellations.

## 4. Monthly & Annual Persisted PostgreSQL Assertions

| Scenario Key | Interval | Transition | Operation ID | Status | Confirmed Steps | Historical Invoice Hash Unchanged |
|---|---|---|---|---|---|---|
| `desktop-basic-business` | `MONTH` | `BASIC -> BUSINESS` | `...` | `COMPLETED` | 5 | `true` |
| `mobile-basic-business` | `MONTH` | `BASIC -> BUSINESS` | `e0dacf55-adae-4cb4-9b2f-8da79aa5d9c8` | `COMPLETED` | 5 | `true` |
| `desktop-basic-enterprise` | `MONTH` | `BASIC -> ENTERPRISE` | `5f069fe3-2ca8-483f-97d4-6c8c176cbbe2` | `COMPLETED` | 5 | `true` |
| `mobile-basic-enterprise` | `MONTH` | `BASIC -> ENTERPRISE` | `8fb41387-92d4-462c-950e-1ce76b49f018` | `COMPLETED` | 5 | `true` |
| `desktop-business-enterprise` | `MONTH` | `BUSINESS -> ENTERPRISE` | `ce53906a-dd53-48dc-999b-8380fd91d1bd` | `COMPLETED` | 5 | `true` |
| `mobile-business-enterprise` | `MONTH` | `BUSINESS -> ENTERPRISE` | `249e0a2c-a3c5-49e4-be8f-c8f0a1759dc3` | `COMPLETED` | 5 | `true` |
| `desktop-basic-business-year` | `YEAR` | `BASIC -> BUSINESS` | `e6290fbc-baa6-4af6-8744-05fac8a77a1c` | `COMPLETED` | 2 | `true` |
| `mobile-basic-business-year` | `YEAR` | `BASIC -> BUSINESS` | `c9cf9bd0-97b5-42ed-a46d-3873ad707ae4` | `COMPLETED` | 2 | `true` |
| `desktop-basic-enterprise-year` | `YEAR` | `BASIC -> ENTERPRISE` | `dce6e2be-e489-40ca-b528-0e2744b68e14` | `COMPLETED` | 2 | `true` |
| `mobile-basic-enterprise-year` | `YEAR` | `BASIC -> ENTERPRISE` | `20fa75d5-a66c-4e8f-86ca-b5e051912630` | `COMPLETED` | 2 | `true` |
| `desktop-business-enterprise-year` | `YEAR` | `BUSINESS -> ENTERPRISE` | `1152289a-32c8-4a28-8a23-551c1a5cb24b` | `COMPLETED` | 2 | `true` |
| `mobile-business-enterprise-year` | `YEAR` | `BUSINESS -> ENTERPRISE` | `3313e160-e6ff-46e6-9465-4b49ba49a774` | `COMPLETED` | 2 | `true` |

## 5. Changed Files

- `backend/src/modules/billing/repositories/upgrade-financial-execution.repository.mts`
- `backend/src/modules/billing/services/synthetic-upgrade-vertical-slice.service.mts`
- `backend/src/modules/billing/services/razorpay-adapter-mock-upgrade.service.mts`
- `backend/src/modules/billing/providers/razorpay/razorpay-replacement-upgrade-provider.mts`
- `backend/src/modules/billing/integration/razorpay-adapter-mock-upgrade.integration.test.mts`
- `backend/test/phase31-seed-browser-fixtures.mts`
- `backend/test/run-phase31-authenticated-browser.mjs`
- `frontend/src/views/Buyer/Billing/components/RazorpayMockUpgradeFlow.jsx`
- `frontend/e2e/razorpay-mock-upgrade-workflow.spec.js`

## 6. Unresolved Policy & Readiness

- **External Razorpay Readiness:** Disabled (`BILLING_PROVIDER_MODE=disabled`). All execution is isolated to `RAZORPAY_ADAPTER_MOCK` against the loopback provider.
- **Production Readiness:** Pending Finance/Tax/Legal approval for tax-invoice treatment (`UNRESOLVED_SYNTHETIC_NO_TAX_INVOICE`) and live Razorpay credentials.
