# Phase 3 readiness

## Safe to begin

Phase 2 test-mode adapter, durable operation storage, signed-envelope processing and reconciliation foundations are present. The focused PostgreSQL suite passed. The event-ID contract is confirmed by Razorpay's [webhook validation and testing documentation](https://razorpay.com/docs/webhooks/validate-test/). Phase 3 code work can begin behind a disabled-by-default test-mode approval gate; external test-mode calls and endpoint enablement still require approved credentials/configuration and the middleware-order work below. This is not approval to enable live charging.

## Required gates before provider integration is enabled

1. Rework Express middleware ordering so route-specific raw bytes reach the webhook router before global JSON parsing; verify the assembled application order before mounting.
2. Obtain approved test-mode credentials and webhook configuration through the approved secret-injection path. Keep live authorization absent.
3. Approve commercial price/cadence, trial, renewal, grace, cancellation and tax/invoice policy; configuration intentionally remains non-chargeable while these are pending.
4. Define operator access, alerting, retention and reconciliation runbook ownership, then test deployment-level retries and worker supervision.
5. Review the unrelated dirty-tree migration drift before any deployment migration is assembled.

Checkout, live charging, tax invoice issuance, automatic entitlement activation, customer-facing billing UI and Procurement add-on billing remain outside this phase.
