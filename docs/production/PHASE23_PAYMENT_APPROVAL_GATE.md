# Phase 23 — First Payment Approval Gate

## Verdict: BLOCKED BEFORE FIRST PROVIDER REQUEST

No Razorpay API request, Dashboard mutation, hosted checkout, public tunnel probe/configuration, or paid entitlement activation was performed. Provider and entitlement flags remain disabled. The user has not authorized these external actions.

| Gate item | Required concrete value | Current status |
|---|---|---|
| Synthetic organization | Disposable external-payment-only organization and owner | Not designated. Do not reuse the Phase 14 E2E organization by default. |
| Plan ID | BASIC monthly Test Mode `plan_...` | Missing. |
| Amount/interval | Approved amount, INR, monthly | ₹1,999 is a draft only (199,900 paise). Not approved. |
| Total cycles | Approved positive integer | Missing. |
| Commercial policy | GST, trial, cancellation/refund/grace/renewal, feature limits | Missing/undecided. |
| Credentials | Test Key ID and API secret verified against the intended Test account | Backend config has presence and test-prefix only; no Razorpay validation. |
| Webhook secret | Separate approved secret installed in backend and Dashboard | A local secret is present; Dashboard match and signing configuration are unknown. |
| Tunnel | Exact live tunnel ID, local target, expiry, external access policy and HTTPS URL | Unverified. Supplied URL says `-5000`; 5000 is another local Node app, while guarded backend is 51000. |
| Webhook config | URL, supported events, active status and delivery history | Unknown; no Dashboard inspection/change. |
| Entitlement | Expected before/during/after local state for the selected disposable org | No organization selected; provider bridge remains off. |
| Cleanup/rollback | Approved cancel/reconcile/restore/retention procedure | Proposed below; needs owner approval. |
| Explicit action approval | API request, Dashboard change, checkout | Not given. |

## Exact proposed subscription request

Not sent. Once inputs are approved, server would issue the following recurring-subscription request (the actual numeric cycle count must be provided as a JSON integer):

```http
POST https://api.razorpay.com/v1/subscriptions
Authorization: Basic <server-side Test Key ID and API Secret>
Content-Type: application/json
```

```json
{
  "plan_id": "<approved BASIC monthly Test Mode plan ID>",
  "total_count": <approved integer cycle count>,
  "customer_notify": true,
  "notes": { "bidmi_idempotency_key": "<durable internal operation key>" }
}
```

The Plan must already exist and be verified to carry the approved INR paise amount and monthly interval. No Plan, amount, cycle count, organization or provider subscription ID can be selected from current evidence.

## Expected isolated state and rollback

Before payment and after checkout authorization without a verified qualifying capture, the disposable organization's paid entitlement remains inactive. After verified provider state, payment, amount/currency, tenant mapping and approved policy all pass, only that organization's entitlement may activate. On cleanup, cancel the test subscription under the approved cancellation policy, reconcile provider and local state, verify the local payment/subscription/event records and tenant association, restore only the synthetic organization's prior entitlement state, return flags to their original disabled values, and retain audit evidence under the approved retention policy. No cleanup deletion is authorized by this plan.

## Authorization requested

The next external step remains blocked until the missing values above are supplied and reviewed. At that point request explicit, separate authorization for (1) the first Razorpay Test Mode API request, (2) any Dashboard change, (3) any tunnel exposure/configuration, and (4) checkout/simulated authorization. No Live Mode or real payment method is in scope.
