# Phase 21 — Razorpay Environment Setup

Updated 2026-10-28. Local inspection only; secret values are intentionally not recorded.

## Observed configuration

The backend development environment has a `RAZORPAY_KEY_ID` with the `rzp_test_` prefix, an API secret, and a webhook secret. No previous webhook secret is configured. These are presence/prefix checks only; no Razorpay API request was made, so credential validity and account capability remain **UNVERIFIED**. The guarded Phase 14 runtime strips provider credentials and runs with `BILLING_PROVIDER_MODE=disabled`, webhook ingress off, test approval off, and entitlement bridge off. Frontend environment files and bundles are not used for these credentials.

The API now rejects a non-Test Key ID when `BILLING_PROVIDER_MODE=razorpay_test`. Webhook rotation accepts the current secret and an optional previous secret only when its explicit UTC expiry is still in the future. The previous secret is not a replacement for the current secret. Webhook ingress also requires the current secret.

Expected backend-only settings when an operator authorizes a test:

```env
BILLING_PROVIDER_MODE=razorpay_test
RAZORPAY_KEY_ID=rzp_test_<test-key-id>
RAZORPAY_KEY_SECRET=<test-api-secret>
RAZORPAY_WEBHOOK_SECRET=<separately-generated-dashboard-secret>
# Optional only during bounded rotation:
RAZORPAY_WEBHOOK_SECRET_PREVIOUS=<prior-dashboard-secret>
RAZORPAY_WEBHOOK_SECRET_PREVIOUS_VALID_UNTIL=2026-11-01T00:00:00Z
```

Do not copy secret values into Vite/frontend configuration, source control, reports, or chat. Do not auto-generate or overwrite an existing secret. `RAZORPAY_KEY_SECRET` signs API requests and checkout responses; `RAZORPAY_WEBHOOK_SECRET` verifies Dashboard webhook bodies. They serve different contracts.

## Operator checklist

1. Confirm the configured API key is a Test Mode key using the approved secret manager or Razorpay Dashboard, without disclosing it.
2. Generate/choose a separate webhook signing secret and set `RAZORPAY_WEBHOOK_SECRET` in the backend secret store.
3. Keep provider mode, webhook ingress, and entitlement activation disabled until the plan mapping, webhook route, commercial approvals, and explicit test authorization are complete.
4. If rotating the webhook secret, retain the former secret only through a bounded UTC expiry, then remove both previous-secret variables.
5. Restart only the approved local backend and confirm startup validation. No environment was enabled in Phase 21.
