# Razorpay Replacement Subscription Adapter — Implementation Record

**Date:** 2026-11-26  
**Repository revision:** `85a2f61777866f3c91c6878741ff83cc9c442c83` (`feat/checkpoint-e-payment-lifecycle-e2e-verification`)  
**External provider writes:** none. The dedicated replacement and lifecycle experiment gates remain disabled unless explicitly enabled with their own approval reference.

## Executive result

Implemented a Razorpay-specific provider adapter on the accepted replacement coordinator architecture. It supports one-shot future-start subscription creation, hosted subscription authorization verification, differential Order creation and exact captured-payment verification, provider reads, cycle-end cancellation, and read-only reconciliation. A separate guarded lifecycle experiment runner exists for the ₹100/₹200 Test Mode experiment.

This closes the provider adapter gap, but it does **not** complete an end-to-end executable Buyer upgrade. The accepted coordinator deliberately sets the collection capability attestations to false. It does not yet persist and resume a Checkout Order/payment callback into the coordinator's financial finalization. Thus positive-payable external replacement upgrades remain fail-closed. No actual provider request was sent.

## Implemented files and call paths

- `backend/src/modules/billing/providers/razorpay/razorpay-provider.mts` — HTTP primitives for subscription creation/retrieval, invoice and payment retrieval, Orders creation/retrieval and payment listing, plan creation for the separately approved experiment, and cancellation. Subscription creation accepts `start_at` and notes, has no automatic retry, and validates the returned plan/start data.
- `backend/src/modules/billing/providers/razorpay/razorpay-replacement-upgrade-provider.mts` — `RazorpayReplacementUpgradeProvider` implements the accepted `ReplacementProviderPort`; it validates the source subscription, creates the replacement once with `start_at >= source.currentPeriodEnd`, verifies mandate state separately from payment, creates a quote-bound Order when explicitly invoked, verifies Checkout HMAC and independently fetched payment/order evidence, schedules source cancellation at cycle end, and exposes read-only subscription/Order reconciliation.
- `backend/src/modules/billing/providers/razorpay/razorpay-replacement-upgrade-runtime.mts` — dedicated gated composition factory for `RazorpayHttpProvider` + adapter + `ReplacementUpgradeCoordinatorService`. It requires `BILLING_RAZORPAY_REPLACEMENT_UPGRADE_ENABLED=true`, a non-empty `BILLING_RAZORPAY_REPLACEMENT_UPGRADE_APPROVAL_REF`, non-production runtime and Test Mode. Existing generic checkout and synthetic flags do not enable it.
- `backend/src/modules/billing/services/replacement-upgrade-coordinator.service.mts` — passes the trusted source provider subscription ID to the adapter. Durable operation/journal remains the coordinator's source of execution intent.
- `backend/src/modules/billing/ports/billing-ports.mts` — provider cancellation snapshot includes optional `cancelAtCycleEnd` confirmation.
- `backend/src/modules/billing/providers/razorpay/razorpay-lifecycle-experiment-guard.mts` and `razorpay-lifecycle-experiment.mts` — independently gated lifecycle runner and process-local operation/exposure guard. The runner creates two experiment plans/subscriptions, requires server-verified source capture evidence, schedules the destination at source period end, stops on any destination collection, and attempts cancellation/cleanup. It contains no differential Order step or deprecated subscription add-on.

**Runtime wiring boundary:** the composition factory is implemented but is not mounted by the application Buyer route or started as an upgrade execution service. Existing webhook infrastructure validates signatures and durably deduplicates ordinary billing events, but the upgrade coordinator does not consume Order-paid events to resume/finalize an upgrade. The experiment runner is executable with an injected port but is not a CLI and has no live Razorpay port binding. These are deliberate remaining integration tasks, not evidence of external acceptance.

## Financial and safety behavior

- Subscription mandate authorization only proves subscription state. It returns no differential `paymentId`; it cannot be mistaken for captured differential funds.
- Differential payment uses a separately created Razorpay Order with operation, tenant, replacement subscription, quote fingerprint and collection-kind notes. Verification requires a valid HMAC, exact Order and quote bindings, exact captured payment, exact amount/currency, zero refund, and the payment to appear in the Order's payment list. The replacement subscription must independently be authorized/active and match the expected destination plan. A captured Order alone does not establish upgrade eligibility.
- Adapter mutation calls are single attempt. A timeout or lost response is marked ambiguous and must be reconciled by provider reads; it is never automatically redispatched.
- Source cancellation is requested at cycle end and only reports success when the provider response confirms cancellation or active-with-cycle-end-cancellation. Existing paid access is preserved if the coordinator does not complete.
- Exact tenant, operation and quote are included in provider Order notes. Caller input must still originate from the server's persisted operation and quote; adapter-level note comparison is not a replacement for that DB-bound orchestration.
- The lifecycle runner's ₹310 simulated debit budget consists of source ₹100 + up to ₹5 authorization + destination ₹200 + up to ₹5 authorization. Its separately tracked simulated refund/credit exposure ceiling is ₹310. Operation caps: 2 plan creates, 2 subscription creates, 2 authorization attempts, 2 collection reservations and 2 cancellation attempts. Each amount is reserved before the operation.
- These are process-local guards only. They are not Razorpay-enforced ceilings and do not constrain retries from another process, account-level fees, provider behavior, or a dashboard operation. They must not be presented as a provider debit guarantee. The runner does not combine an upfront add-on with a separate differential collection.
- A future-start subscription can still be subject to provider-specific authorization/collection behavior. The experiment stops and attempts cleanup if the destination creates any immediate captured collection. This is not an approved financial policy.

## Official Razorpay documentation consulted

The adapter follows current official API/Checkout/webhook references; provider behavior and account eligibility still require controlled Test Mode acceptance.

- [Create a Subscription](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/) — subscription creation fields including `start_at`.
- [Subscriptions FAQs](https://razorpay.com/docs/payments/subscriptions/faqs/) — current subscription guidance; deprecated add-ons are not used.
- [Create an Order](https://hdfcbank-collectnow-docs.razorpay.com/api/orders/create/) — one-time Order creation.
- [Standard Checkout integration steps](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) — Order-bound hosted Checkout flow.
- [Checkout signature verification](https://hdfcbank-collectnow-docs.razorpay.com/payments/payment-gateway/flutter-integration/standard/integration-steps/) — server-side HMAC based on stored Order and returned payment IDs.
- [Webhook signature validation](https://razorpay.com/docs/webhooks/validate-test/) — raw-body validation and webhook event identity handling.
- [Cancel a Subscription](https://razorpay.com/docs/api/payments/subscriptions/cancel-subscription/) — provider cancellation semantics.

No universal recurring limit is assumed. Domestic cards, eligible international cards, UPI AutoPay, eMandate and unknown mandate types still require merchant/account/currency/mandate-specific capability evidence. This adapter does not classify a domestic card as eligible for an immediate in-place plan update; it uses a replacement subscription. Unknown capabilities fail closed.

## Verification performed

All tests used mocked HTTP/provider responses or a fresh local disposable PostgreSQL cluster. No Razorpay request was made.

| Check | Command | Result |
|---|---|---|
| Focused adapter, experiment and coordinator tests | `node --import tsx --test src/modules/billing/providers/razorpay/provider.test.mts src/modules/billing/providers/razorpay/razorpay-replacement-upgrade-provider.test.mts src/modules/billing/providers/razorpay/razorpay-lifecycle-experiment.test.mts src/modules/billing/services/replacement-upgrade-coordinator.service.test.mts` (from `backend`) | Exit 0; 24 passed, 0 failed, 0 skipped |
| Fresh PostgreSQL replacement coordinator integration | `node test/run-fresh-isolated-tests.mjs --file src/modules/billing/integration/replacement-upgrade-coordinator.integration.test.mts` (from `backend`) | Exit 0; 1 passed, 0 failed, 0 skipped; 117 migrations applied |
| Full backend regression | `node test/run-fresh-isolated-tests.mjs` (from `backend`) | Exit 0; 538 passed, 0 failed, 0 skipped; 117 migrations applied |
| Backend typecheck | `npm run typecheck` (from `backend`) | Exit 0 |
| Backend build | `npm run build` (from `backend`) | Exit 0 |
| Prisma schema validation | `npx prisma validate` (from `backend`) | Exit 0 |

The accepted synthetic browser workflow was not modified or rerun for this provider-only change. These results do not constitute browser acceptance of a Razorpay replacement workflow.

## Remaining technical and external requirements

1. Persist the differential Order ID and provider step, expose a server-authenticated Checkout completion endpoint/webhook path, validate against persisted tenant/operation/quote records, and resume the existing coordinator without accepting client-supplied financial values.
2. Add mutually exclusive collection strategy execution and evidence handoff to finalization. At present all positive-payable capability attestations are false; no Order is charged by coordinator flow.
3. Wire the gated composition into an authenticated Buyer route and application lifecycle, and make upgrade-aware webhook processing durable/idempotent with out-of-order handling.
4. The experiment runner needs a separately authorized, controlled orchestration port/session for hosted Checkout. Local counters are not a provider-side debit ceiling. No runner execution or external writes are authorized by this implementation.
5. Obtain documented Product/commercial, Finance/Tax and operational approval for replacement cycle, credit/refund, differential collection, invoice and cancellation policies. Actual legal invoice issuance remains disabled.
6. Before any later external Test Mode experiment, require explicit separate authorization naming the verified merchant account/key identity, verified existing or approved plan mapping, exact allowed operations and counts, aggregate simulated debit including authorizations/fees, separate simulated refund/credit exposure, cleanup plan and stop conditions. This implementation alone is not that authorization.

## Release verdict

- **Razorpay adapter implementation:** CONDITIONAL GO for isolated mock-backed development and review.
- **End-to-end Buyer automatic replacement execution:** NO-GO; Checkout completion and coordinator financial finalization are not wired.
- **External Test Mode experiment:** NO-GO pending separate explicit authorization, verified merchant/plan details and an operationally enforced exposure plan.
- **Actual paid upgrades / production:** NO-GO; provider acceptance and required commercial/financial approvals remain outstanding. All application financial execution gates remain disabled.
