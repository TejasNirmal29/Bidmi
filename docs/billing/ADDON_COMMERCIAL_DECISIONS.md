# Procurement Add-on Commercial Decisions Required

> **Roadmap correction:** this is a historical list created while Procurement was being evaluated as a separately paid add-on. That model is rejected. Do not approve or implement add-on prices, intervals, provider checkout, renewal, cancellation, refund, or add-on invoices. The remaining product decisions are the Iravya Procurement feature/limit mapping to the existing Basic, Business, and Enterprise plans; see `PROCUREMENT_FEATURE_INTEGRATION.md`.

No price, interval, tax treatment, or new trial policy is set by this document. Existing tier quotas and manually configured statuses describe feature access, not a commercial price list.

| Decision | Source evidence / safe current behavior | Approval needed before paid test checkout |
|---|---|---|
| Eligibility and dependency on Core plan | No explicit policy found; Procurement subscription is independently organization-scoped. | Which organization types and core plan states may buy/use it? |
| One-time vs recurring | No add-on charge records or checkout flow. | Confirm product model and charge cadence. |
| Monthly / annual intervals | No add-on billing intervals/prices found. | Select supported interval(s), if recurring. |
| Price and currency | Quota/tier values exist but are not monetary prices. | Approve plan/tier price, currency, effective date, and versioning. |
| Trial | Buyer configuration GET currently creates an active `TRIAL` with quota 5 and no end date. | Decide eligibility, duration, quota, payment-method requirement, conversion, and whether existing default trial behavior should change. |
| Manual activation | Platform super-admin can configure status/tier/quota/catalog/date/visibility. | Define whether manual grants remain, who approves them, and whether they are complimentary with expiry. |
| Renewal and grace | No automated renewal or grace policy. | Retry schedule, grace duration, feature access during `PAST_DUE`, and dunning owner. |
| Cancellation | No dedicated add-on cancellation lifecycle. | Immediate vs period end, notice, access end, and confirmation path. |
| Refunds | No subscription refund model. | Eligibility, partial/full treatment, authorization, and ledger behavior. |
| Tax and invoice ownership | Procurement PO/offer taxes concern procurement transactions, not add-on subscription charges. | Tax jurisdiction/rates, inclusive/exclusive pricing, legal invoice issuer, numbering, required fields, and retention. |
| Messaging after expiry | Messaging endpoints do not use the same active-state gate as most feature operations. | Decide whether historical support conversation remains accessible. |
| Existing customer migration | No legacy provider/customer mapping is present. | Identify mapping source and authorize any migration; no automatic conversion is performed. |
| Data retention and deletion | Organization FK cascades on hard deletion; no add-on financial records currently exist. | Approve retention/legal hold behavior before adding financial records. |

Until these decisions are approved, the existing manual/trial feature behavior remains untouched; billing must not infer a chargeable amount or activate Procurement from a Core payment.
