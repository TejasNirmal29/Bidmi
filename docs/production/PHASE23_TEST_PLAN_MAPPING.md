# Phase 23 — Test Plan Mapping

Updated 2026-10-28. Mapping is not ready; no approved internal `PlanPrice` or Razorpay Test Mode Plan IDs were supplied.

| Internal plan | Interval | Draft amount (INR paise) | Plan ID | Approved cycle count | GST/trial/cancel policy | State |
|---|---|---:|---|---|---|---|
| BASIC | MONTH | 199900 | Missing | Missing | Missing | Not checkout eligible |
| BASIC | YEAR | 1999000 | Missing | Missing | Missing | Not checkout eligible |
| BUSINESS | MONTH | 599900 | Missing | Missing | Missing | Not checkout eligible |
| BUSINESS | YEAR | 5999000 | Missing | Missing | Missing | Not checkout eligible |
| ENTERPRISE | Custom | Draft starting amount only | None | Contract-specific, missing | Contract-specific, missing | Contact Sales; no public checkout |

Razorpay plan amounts use the smallest currency unit. The linked Plan must be verified for amount, INR currency, period and interval. Plan IDs use Razorpay identifiers (normally `plan_...`), but their prefix alone does not prove Test Mode. Mode/account ownership and provider values require an authorized, credentialed provider lookup; no such lookup was made. A local ID-format check cannot establish provider state.

## Implemented request contract

The existing recurring integration uses server-side `POST https://api.razorpay.com/v1/subscriptions`, not Orders. After all internal approval gates pass, its body is:

```json
{
  "plan_id": "<approved BASIC monthly Test Mode plan ID>",
  "total_count": <approved positive integer>,
  "customer_notify": true,
  "notes": { "bidmi_idempotency_key": "<durable internal operation key>" }
}
```

The `total_count` above is a placeholder, not a string to send: the actual JSON value must be an approved integer. The Plan record supplies its billing period/interval and INR paise amount. The server persists pending state before provider creation, uses internal idempotency, does not retry an ambiguous subscription POST, and requires reconciliation for uncertain outcomes. It does not send a customer ID in this subscription request. The frontend checkout uses the resulting subscription ID. Callback verification uses the subscription-specific HMAC-SHA256 message `payment_id|subscription_id` with the API Key Secret; it does not use the Orders signature formula. Provider events/reconciliation remain the basis for verified final state; checkout authorization alone does not prematurely grant paid access.

Razorpay's Plan API creates the reusable plan and uses its ID when a subscription is created. Dev Tunnels bind configured tunnel ports to local ports; port numbers are included in the displayed port-specific URL, and anonymous access is an explicit access-control setting. See [Razorpay Plan API](https://razorpay.com/docs/api/payments/subscriptions/create-plan/) and [Microsoft Dev Tunnels CLI reference](https://learn.microsoft.com/en-us/azure/developer/dev-tunnels/cli-commands).

Before mapping, obtain written approvals, inspect provider Plan data in Test Mode, compare exact amount/currency/period/interval, approve cycle count, and persist internal plan-price mapping. Reject missing or mismatching records. Do not create or edit Plans without separate operator authorization.
