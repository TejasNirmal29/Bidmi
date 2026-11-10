# Phase 20 — Razorpay Test Dashboard Operator Checklist

Do not apply these changes until BID MI's billing owner approves the commercial decisions and authorizes Test Mode setup. Do not use Live Mode.

1. Confirm the merchant account has Razorpay Subscriptions enabled for the account and the required recurring methods enabled. Eligibility and methods vary by account; confirm in the merchant dashboard.
2. Select **Test Mode** and obtain test API key ID/secret through the approved secret manager/local configuration path. Never paste credentials into reports, tickets, browser storage, or chat.
3. Have the billing owner approve per-plan amounts, currency, tax treatment, MONTH/YEAR periods, total cycle counts, renewal/grace/failure rules, cancellation timing, refund handling and invoice issuer. No amount is approved by this checklist.
4. Create four Test Mode plans only after item 3: BASIC monthly, BASIC annual, BUSINESS monthly and BUSINESS annual. Capture each provider Plan ID in the approved secret/configuration process and map it to the matching approved `PlanPrice`. Verify the API's required item, period, interval and currency fields in the current [Create Plan API documentation](https://razorpay.com/docs/api/payments/subscriptions/create-plan/).
5. Confirm the application's subscription `total_count` matches the approved cycle count. Check provider-supported interval/plan constraints against the current [Create Subscription API documentation](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/).
6. Expose an approved Test Mode webhook endpoint that is reachable from Razorpay. Do not expose the local database or create a tunnel without an authorized operational review.
7. Configure only the events required by the implementation and approved runbook. Store the signing secret separately from API credentials. Verify raw-body HMAC and event ID behavior using [Razorpay webhook validation guidance](https://razorpay.com/docs/webhooks/validate-test/).
8. Set and record dashboard callback/redirect settings if applicable. Hosted checkout is initialized by BID MI using `subscription_id`; test the current [Subscriptions integration guide](https://razorpay.com/docs/payments/subscriptions/integration-guide/) against the configured account.
9. Before the first API call, approve a dedicated synthetic organization, test window, owner/operator, allowed test actions, and cleanup/reconciliation procedure. The local runner currently disables all Razorpay network capability.
10. After approval, run one BASIC monthly authorization, verify backend signature/provider fetch/webhook correlation and entitlement gate, then reconcile provider/local records. Only continue annual, renewal, failure or cancellation scenarios if separately covered by the approved test plan.

## Current completion

No plans or settings were created or changed. No provider request was made. Approval, approved commercial inputs, usable isolated test credentials, and an approved reachable webhook endpoint were not evidenced in this review. Real Test Mode work is BLOCKED pending those prerequisites and explicit operator approval.
