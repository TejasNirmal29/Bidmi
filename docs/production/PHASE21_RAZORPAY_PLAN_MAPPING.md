# Phase 21 — Razorpay Plan Mapping

## Verdict: NO APPROVED PLAN MAPPINGS

The application has internal plan and price records and recurring subscription support, but no approved commercial price, tax policy, term count, or Razorpay Test Mode Plan ID was evidenced. No plan was created in Razorpay and no ID or amount is hardcoded in the frontend. Checkout must remain unavailable when the internal plan/price mapping is missing or unapproved.

| Proposed plan | Internal code/price record | Frequency | Currency/minor-unit amount | Test Plan ID | Total count | Tax/trial/cancel policy | Status |
|---|---|---|---|---|---|---|---|
| BASIC MONTHLY | BASIC / missing approved price | Monthly | Not approved | Missing | Not approved | Not approved | Blocked |
| BASIC ANNUAL | BASIC / missing approved price | Annual | Not approved | Missing | Not approved | Not approved | Blocked |
| BUSINESS MONTHLY | BUSINESS / missing approved price | Monthly | Not approved | Missing | Not approved | Not approved | Blocked |
| BUSINESS ANNUAL | BUSINESS / missing approved price | Annual | Not approved | Missing | Not approved | Not approved | Blocked |
| ENTERPRISE CUSTOM | Custom quote required | Contract-defined | Not approved | None/public checkout not allowed | Contract-defined | Contract approval required | Contact Sales; no fixed checkout |

Before mapping, the billing owner must approve currency, amount (in major units and smallest-unit conversion), tax treatment, billing frequency, total cycles, trial duration, renewal and failure/grace behavior, cancellation/effective date, refunds, plan version, and tenant entitlements. Then create Test Mode plans only with explicit authorization and record each provider ID through the approved backend configuration process. Verify the provider amount and interval match the corresponding approved internal price. A mismatch or missing value must reject checkout.

No plan prices or IDs were invented, and no external Plan API call was made.
