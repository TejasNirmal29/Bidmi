# Phase 35 — Razorpay Test Mode Verification Procedure

**Status: PREPARED, NOT AUTHORIZED OR EXECUTED.** This runbook separates local synthetic verification from the first external Test Mode checkout. It does not authorize API calls, Dashboard changes, tunnel exposure, SMTP, or a customer charge. Production/live mode is out of scope.

## Gate 0 — approvals and environment

Do not proceed to an external provider request until the operator explicitly authorizes that test and the commercial decisions in [`COMMERCIAL_DECISIONS_REQUIRED.md`](COMMERCIAL_DECISIONS_REQUIRED.md) are approved. In particular, obtain all four BASIC/BUSINESS monthly/annual prices and matching Test Mode Plan IDs, cycle counts, tax treatment, trial/recovery/cancellation terms, and a test organization/account owner.

Use a newly provisioned isolated test environment and synthetic organization. Do not reuse `bidmi_dev`, production data, real customer accounts, production environment files, or production credentials. Keep Live Mode disabled. Inject Test Mode credentials and webhook secrets only through the approved secret manager/process environment; do not put values in command arguments, shell history, source control, test output, browser storage, or this evidence report.

Before the first request, verify configuration without displaying values:

- Provider mode is `razorpay_test`; live authorization is absent/false.
- Test checkout and Test Mode approval flags are true and the approval reference is non-empty.
- `RAZORPAY_KEY_ID` is present and has the Test Mode prefix; `RAZORPAY_KEY_SECRET` is present.
- Current webhook secret is present. If rotating, previous secret and UTC expiry are paired and unexpired. The application verifies HMAC over the raw body.
- `BILLING_COMMERCIAL_POLICY_JSON` parses and has approved prices/decision references that exactly match active `PlanPrice` versions, intervals, amounts, currencies, Razorpay Plan IDs, cycle counts, cancellation/recovery policy, and enabled entitlement activation.
- Public webhook ingress, if required, is restricted to the intended HTTPS endpoint and is independently verified. No Dev Tunnel or public route is presumed valid from its URL alone.
- Backup and restore, outbox delivery worker operation, webhook worker recovery, health monitoring, and rollback have environment-specific evidence.

If any check is false, malformed, or unverified, stop before making a provider request. Never print the commercial-policy JSON or credential values while checking them.

## Gate 1 — repeat local synthetic verification

From `J:\Iravya\Bidmi\backend`, use the isolated disposable runner:

```powershell
npm test -- --file src/modules/billing/integration/injected-webhook-inbox.integration.test.mts
npm run typecheck
npx prisma validate
```

The focused test must use its synthetic provider and disposable PostgreSQL only. It covers raw-body signature handling, durable inbox persistence, provider verification, payment/entitlement checks, and replay behavior. It is **not** evidence that Razorpay accepted credentials, a Dashboard plan, a webhook, or a payment. Run `npm test` and the guarded browser suites before any candidate release when source or policy changes warrant full regression.

## Gate 2 — create and verify provider plans (operator action after authorization)

After approved commercial values exist, an authorized operator creates exactly four **Test Mode** plans: BASIC monthly/annual and BUSINESS monthly/annual. Record provider plan IDs in the protected approval record, then verify each retrieved plan's interval/amount/currency semantics against the approved value and application `PlanPrice` record before checkout is enabled. Do not create Enterprise plans unless Enterprise pricing/terms are approved. Do not copy synthetic fixture values such as `plan_test_only` into a real account.

## Gate 3 — one controlled customer-authorized checkout (explicit authorization required)

Use only an operator-controlled synthetic Buyer organization and an approved test plan. Record the organization and test subscription identifiers in a restricted evidence location. Through the authenticated customer Billing UI:

1. Select the exact approved interval and review displayed terms.
2. Start one subscription checkout with an idempotency key; record the application operation and provider subscription reference without recording secrets or payment credentials.
3. Complete only the provider's simulated Test Mode authorization. Do not enter or use a real customer's payment method.
4. Confirm the client checkout signature is verified by the application and that the server fetches provider subscription/payment state. A browser callback or webhook acceptance alone is not payment proof.
5. Confirm the persisted subscription is pending until qualifying verified provider state is processed. Confirm a successful captured payment has the expected subscription linkage, amount, currency, and active billing period before the entitlement bridge grants access.

Stop if identity, amount, currency, Plan ID, cycle count, provider state, or signature differs from the approved fixture. Do not retry an ambiguous provider POST; reconcile its provider operation first.

## Gate 4 — signed webhook and lifecycle evidence

Configure the Test Mode webhook only after endpoint ownership, HTTPS routing, raw-body preservation, secret handling, and delivery monitoring are verified. Deliver the provider-signed event to the exact approved endpoint. Capture event ID/type, HTTP result, inbox state progression, signature result, synchronizer result, and resulting local subscription/payment/entitlement state. Never paste the signature, webhook secret, raw authorization headers, or customer credentials into the report.

Then, using provider-supported Test Mode simulation and explicit operator authorization, verify:

- Duplicate delivery is acknowledged safely and does not duplicate payment, transition, or lifecycle notification records.
- A distinct successful renewal advances the billing period and creates one correctly linked payment/history record.
- Failed payment remains failed/`PAST_DUE` according to the approved recovery/grace policy and does not grant new paid entitlement.
- Cancellation takes effect at the approved time only after provider confirmation; no undo is claimed unless an approved provider-supported operation is added and verified.
- Reconciliation agrees between provider subscription/payment state and local records; unresolved differences remain blocked for operator review.

## Gate 5 — cleanup and evidence

Keep synthetic subscription/account identifiers and redacted provider evidence. Revoke temporary credentials/webhook secrets when the test owner directs; rotate test secrets after suspected disclosure. Remove only the test organization through the approved disposable-environment cleanup process after retaining necessary audit evidence. Never delete shared or production billing records to clean up a test.

Evidence checklist: approval reference; environment/mode; four plan-ID-to-policy matches; synthetic organization; checkout operation/subscription IDs; signature verification result; webhook event IDs and inbox statuses; verified payment amount/currency/status/period; entitlement before/after; replay counts; reconciliation result; notification delivery result; cleanup/credential-rotation result; test command output and exit code. Redact all credentials and payment personal data.

## Current execution state

Only local synthetic coverage is established by the Phase 34 evidence. No external Razorpay request, plan creation, webhook delivery, or Test Mode checkout was made for this phase. The first such request remains behind explicit operator authorization and the commercial/configuration gates above.
