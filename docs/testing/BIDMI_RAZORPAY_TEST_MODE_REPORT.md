# BID MI Razorpay Test Mode Integration Report

**Date:** 2026-11-03  
**Repository:** `J:\Iravya\Bidmi`

## Verdicts

- **Razorpay Test Mode integration: BLOCKED.** The operator reports Dashboard Test Mode access is available, but this workspace has no approved commercial policy, four populated approved plan mappings, isolated Test Mode credentials, verified webhook routing, operational approvals, or explicit external verification authorization. No Razorpay API/dashboard request was made.
- **Production / Live Mode: NO-GO.** Live Mode remains disabled. This report does not authorize production deployment or commercial changes.
- **Synthetic billing behavior: PASS for focused tests.** 29/29 tests passed against fake/injected providers and local loopback HTTP only; no payment provider was contacted.

## Current preflight evidence

Ran `npm run release:preflight` from `backend`. Exit **1** (expected fail-closed); output contains fixed status labels only, no credential values:

- `liveModeDisabled`: `VALID`
- `razorpayTestMode`, `testModeApproval`: `MISSING`
- `plan_basic_month`, `plan_basic_year`, `plan_business_month`, `plan_business_year`, `fourPlanMappings`: `MISSING`
- billing interval, term, trial, renewal/recovery, cancellation, tax, invoice, plan-change and entitlement approvals: `MISSING`
- commercial, checkout/provider and cancellation/provider gates: `MISSING`
- webhook signing: `MISSING`
- backup/restore, migration, deployment/monitoring and provider Plan ID existence evidence: `MISSING`
- email outbox worker: `DISABLED`

The checked-in `backend/.env.razorpay-test.example` is explicitly a blank template: `BILLING_PROVIDER_MODE=disabled`, checkout/approval/webhook/entitlement gates disabled, provider credentials and commercial policy empty. This is template evidence only; secrets or local secret files were not printed or copied.

## Four required mappings

The current preflight did not find approved local price/policy records. No price, currency, interval count, approval reference or provider ID can be asserted from the available evidence.

| Mapping | Approved local price | Approval reference | Test Mode Plan ID | Verification |
|---|---|---|---|---|
| BASIC Monthly | Missing | Missing | Missing | BLOCKED |
| BASIC Yearly | Missing | Missing | Missing | BLOCKED |
| BUSINESS Monthly | Missing | Missing | Missing | BLOCKED |
| BUSINESS Yearly | Missing | Missing | Missing | BLOCKED |

The application’s status path requires exactly one current approved database price and one policy entry per mapping. Currency, `amountMinor`, and `razorpayPlanId` must match across both sources; provider IDs must be unique. A syntactically valid `plan_…` identifier does not prove that it exists in Razorpay.

## Required operator setup

Do these steps in order. Dashboard access by itself does not satisfy the external verification authorization gate.

1. **Finance:** approve the four prices and currency with effective dates; approve MONTH/YEAR billing intervals and provider cycle counts; record references. Approve trial, renewal retries/grace/failure restrictions, cancellation/reactivation/retention, plan-change timing/proration/over-quota behavior, entitlement activation, tax source/treatment/place-of-supply and invoice issuer/document/numbering/compliance policies.
2. **Platform Admin:** publish/map the four approved local price records and four approved policy entries. Confirm exact amount/currency and unique interval mapping. Preserve the approval references and effective intervals.
3. **Infrastructure/security:** create an isolated Test Mode environment and provision values through the approved secret manager, never source control or report files. Required secret names: `RAZORPAY_KEY_ID` (`rzp_test_…`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. Keep Live Mode unauthorized. Set a deployment-specific `BILLING_CONTROL_ENVIRONMENT`.
4. **Infrastructure/security:** expose the app’s HTTPS webhook URL `https://<authorized-host>/api/v1/billing/webhooks/razorpay`; configure the approved Razorpay event list in the Test Mode dashboard; store the webhook signing secret securely. Obtain ownership/routing approval and verify exact raw-body signature handling, duplicate delivery, retry and monitoring. Do not place credentials or secrets in URLs.
5. **Platform Admin / QA:** add the Test Mode approvals and controls only after their corresponding evidence is approved. Relevant variables in `backend/.env.razorpay-test.example` include `BILLING_PROVIDER_MODE`, `BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED`, `BILLING_RAZORPAY_TEST_APPROVED`, `BILLING_RAZORPAY_TEST_APPROVAL_REF`, `BILLING_RAZORPAY_TEST_ACTIVATION_APPROVAL_REF`, `BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED`, `BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF`, `BILLING_RAZORPAY_WEBHOOK_ENABLED`, `BILLING_RAZORPAY_WEBHOOK_HTTPS_VERIFIED`, `BILLING_RAZORPAY_WEBHOOK_HTTPS_APPROVAL_REF`, `BILLING_RAZORPAY_TEST_OPERATIONAL_GATES_VERIFIED`, `BILLING_RAZORPAY_TEST_OPERATIONAL_APPROVAL_REF`, and `BILLING_ENTITLEMENT_BRIDGE_ENABLED`. `BILLING_COMMERCIAL_POLICY_JSON` must contain only the approved policy. Keep every flag false until its evidence is collected; never set `BILLING_LIVE_MODE_AUTHORIZED=true`.
6. **External-test approver:** issue separate written authorization naming the Test Mode account, test window, permitted provider operations, the four approved Plan IDs, and test limits. Record the approval reference. This is required before invoking Platform Admin’s `VERIFY RAZORPAY TEST CONNECTION` action. That action performs actual provider requests to validate credentials and all four Plan IDs, so it was not invoked.
7. **After provider verification only:** review its audit result and matching verification fingerprint. Then, under a distinct manual activation approval, enable environment-scoped Test Mode checkout using the exact confirmation `ENABLE RAZORPAY TEST CHECKOUT`. Keep access limited to synthetic test identities. Disable checkout after the approved run while retaining webhook reconciliation as policy requires.

## Implemented integration and security review

Relevant implementation inspected: Razorpay config/provider, Core checkout, checkout verification, webhook ingress/synchronizer, Platform Admin Test Mode controls and release preflight.

- Checkout is server-side, requires an authenticated organization Buyer with `PROCUREMENT_ADMIN`, approved price/policy, provider Test Mode approval, entitlement bridge and environment-scoped Platform Admin checkout enablement. Browser input does not select amount, provider Plan ID or organization ownership.
- Subscription creation uses an idempotency key and provider-operation ledger; ambiguous subscription POSTs are not automatically retried. New records stay `PENDING_AUTHORIZATION` and do not grant entitlements.
- The browser receives the public Key ID only, never the Key Secret or webhook secret. Checkout callback signature, provider subscription/payment ownership and price are checked server-side before payment persistence/activation. A browser callback alone cannot activate entitlement.
- Webhooks use exact raw request bytes, HMAC verification, bounded body/event identifiers, durable inbox, duplicate/event replay handling and retryable persistence failures. Ingress is disabled by default and runtime rejects Live Mode.
- Entitlement activation is tenant-bound and requires verified provider evidence plus explicit policy. Tests include foreign-tenant denial, invalid signature/identity/price rejection and explicit activation blocking.
- No confirmed code defect was found in this focused review. This source review and synthetic suite do not substitute for external Test Mode evidence or independent security assessment.

## Tests executed

Initial sandboxed run of focused billing tests: **24 passed, 5 failed**, exit 1. All five failures were local webhook HTTP tests rejected by sandbox loopback `EACCES`; no application assertion failed. Reran the same tests in the authorized local test boundary; final result:

| Test scope | Passed | Failed | Skipped | Exit |
|---|---:|---:|---:|---:|
| Razorpay config/provider, webhook signature/router/runtime, Core checkout and callback verification | 29 | 0 | 0 | 0 |

All provider interactions in these tests use fake/injected providers and local HTTP servers. No Razorpay dashboard/provider calls, subscriptions, checkout payments, external webhooks, real SMTP, shared database or production database were used. No application code changed, so broad regression was not repeated.

## External execution record

| Scenario | Result |
|---|---|
| Verify Test Mode account credentials | NOT RUN — external authorization and configured isolated credentials absent |
| Verify four Plan IDs against Razorpay | NOT RUN — approved mappings/IDs and authorization absent |
| Create subscription / Checkout payment | NOT RUN — checkout and approvals disabled/missing |
| Signature/payment verification with actual provider response | NOT RUN — no provider response |
| Actual webhook delivery, replay and payment-to-subscription linkage | NOT RUN — endpoint/signing configuration absent |
| Organization entitlement activation from actual provider event | NOT RUN — no verified external event |
| Actual renewal, failure, cancellation | NOT RUN — requires approved policy and external Test Mode flows |

**Test Mode decision: NO-GO pending prerequisites.** **Production decision: NO-GO.** Do not describe blocked or synthetic cases as successful external provider tests.
