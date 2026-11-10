# BID MI Phase 27 Razorpay Test Mode Setup Checklist

Date: 2026-10-28

## Before Test Mode configuration

- [ ] Operator supplies approved prices and billing interval/cycle count for BASIC monthly, BASIC annual, BUSINESS monthly, BUSINESS annual.
- [ ] Operator supplies approved tax, trial, cancellation/refund and effective-date policy.
- [ ] Operator supplies actual Razorpay Test Mode Plan IDs; no Plans are created by BID MI.
- [ ] Confirm backend-only Test Mode credentials in the development environment without displaying values.
- [ ] Configure a dedicated webhook secret, distinct from the Razorpay API secret; preserve the previous secret only during a bounded rotation window.
- [ ] Confirm provider mode is `razorpay_test` only with an explicit test approval reference; keep Live Mode disabled.
- [ ] Confirm the webhook route and raw-body validation using local security tests before exposing a tunnel.
- [ ] Verify the tunnel forwarding target and access policy before adding it to Razorpay; no tunnel probe or Dashboard change occurred in Phase 27.
- [ ] Use a fresh synthetic organization in the guarded disposable test database.
- [ ] Keep the entitlement bridge disabled until the controlled test is approved and test-only entitlement evidence is established.
- [ ] Rotate the previously exposed SMTP credential before enabling SMTP delivery.
- [ ] Obtain explicit operator approval before the first Razorpay API request, Dashboard change, or external checkout.

## Four-variant mapping worksheet

| Variant | Approved INR amount | Interval | Total count | Tax/trial policy | Razorpay Test Plan ID | Mapping state |
|---|---:|---|---:|---|---|---|
| BASIC monthly | Not supplied | MONTH | Not supplied | Not supplied | Not supplied | Blocked |
| BASIC annual | Not supplied | YEAR | Not supplied | Not supplied | Not supplied | Blocked |
| BUSINESS monthly | Not supplied | MONTH | Not supplied | Not supplied | Not supplied | Blocked |
| BUSINESS annual | Not supplied | YEAR | Not supplied | Not supplied | Not supplied | Blocked |

The application must compare the approved server policy to the active database price, currency, interval, cycle count, and Razorpay Plan ID. INR amounts are stored/sent in minor units. Draft prices are not approvals.

## External test sequence after approval

Use one synthetic test organization and a simulated payment method. Record the operation ID, provider subscription ID, verified webhook event ID, payment row, subscription state/history, organization mapping, and entitlement evidence. Verify browser refresh and duplicate delivery, then reconcile local and provider state. Do not use Live Mode or a real payment method.
