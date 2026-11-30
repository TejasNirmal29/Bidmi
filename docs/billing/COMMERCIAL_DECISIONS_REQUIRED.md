# Billing commercial decisions requiring approval

## Phase 35 approval sheet (2026-10-29)

All values below are **PENDING**. Empty values are intentionally not inferred from UI copy, draft prices, synthetic fixtures, prior proposals, or provider plan names. Record the approving owner, decision date, and durable decision reference for every approved row before placing values in `BILLING_COMMERCIAL_POLICY_JSON` or enabling checkout.

| Decision | Required exact value(s) | Current disposition |
|---|---|---|
| BASIC monthly | Amount, currency, tax-inclusive/exclusive basis, effective date, approved `PlanPrice` version, Razorpay Test Mode Plan ID | Pending; no price/Plan ID approval exists. |
| BASIC annual | Amount, currency, tax-inclusive/exclusive basis, effective date, approved `PlanPrice` version, Razorpay Test Mode Plan ID | Pending; no price/Plan ID approval exists. |
| BUSINESS monthly | Amount, currency, tax-inclusive/exclusive basis, effective date, approved `PlanPrice` version, Razorpay Test Mode Plan ID | Pending; no price/Plan ID approval exists. |
| BUSINESS annual | Amount, currency, tax-inclusive/exclusive basis, effective date, approved `PlanPrice` version, Razorpay Test Mode Plan ID | Pending; no price/Plan ID approval exists. |
| Billing recurrence and term | Offered intervals, cycle count for monthly and annual subscriptions, treatment at term end | Pending. `MONTH=12` and `YEAR=1` exist only in the synthetic test fixture and are not customer approvals. |
| Trial | Enable/disable, eligible organizations, duration, one-trial rule, payment-method requirement, abuse controls, post-expiry behavior | Pending. No customer trial may be issued until approved and configured. |
| Renewal/recovery | Provider retry timing, application retry schedule, grace period, entitlement restriction during grace, customer recovery path, notification schedule | Pending. Automatic provider renewals are processed when verified; the portal has no manual retry/recovery action. |
| Upgrade/downgrade | Effective timing, proration/credit/refund treatment, over-quota handling, eligibility and customer authorization rules | Pending. Platform review approval does not execute a provider change. |
| Cancellation/reactivation | Immediate or period-end timing, cancellation effective date, whether reactivation is permitted and until when, retention/export/deletion behavior | Pending. Existing cancellation action is disabled unless policy and provider confirmation permit it; no undo operation exists. |
| Refunds | Eligible cases, limits, approval roles, timing, tax/credit-note treatment, provider operation and reconciliation | Pending; no refund operation is exposed. |
| GST/tax | Inclusive/exclusive basis, classification/rate source, place-of-supply rule, CGST/SGST/IGST handling, compliance reference | Pending; subscription tax is not calculated. Procurement tax defaults are not reused. |
| Invoices | Issuer/legal identity, authoritative source (application or Razorpay), numbering, required fields, document retention/download authorization, credit-note/refund linkage | Pending; invoice history can display persisted records, but no document download is enabled. |
| Enterprise | Quote-only or packaged pricing, approval and contract flow, billing terms, invoice authority | Pending; contact form records an inquiry only. |
| Legacy organizations | Mapping to paid, complimentary, internal or grandfathered access, customer communications and entitlement-change authorization | Pending; existing organizations with `billingEnforced=false` retain compatibility behavior. |
| Billing administration | Role/permission matrix, dual approval thresholds, audit retention, support escalation | Pending where not already defined by current platform roles. |

### Approval record template

For each decision, record: `decision key`, exact approved value, business owner, finance/compliance owner where applicable, approval date, durable decision reference, effective date, affected plan/price version, and any superseding decision. Do not put credentials or secrets in this document.

The following values remain deliberately unset. The Phase 1 commercial policy defaults to `checkoutEnabled: false`, an empty price list, and pending approvals. No customer charge, trial, tax calculation, invoice issuance, or legacy subscription conversion is enabled.

| Decision | Current safe default | Required owner/input |
|---|---|---|
| Basic/Business/Enterprise prices | No prices configured. | Product/finance: approved monthly and annual amounts, currency, and quote-only Enterprise rules. |
| Billing intervals and annual discount | No interval is commercially approved. | Product/finance: offered intervals and discount/rounding terms. |
| Trial | No trial issuance or conversion. | Product: eligibility, duration (request mentions 30 days but is not treated as approval), one-trial enforcement, payment method requirement, abuse rules, and expiry access. |
| Renewal failures | No retry or grace behavior. | Finance/operations: retry schedule, grace duration, notifications, restriction and recovery behavior. |
| Upgrade/downgrade | No changes/proration. | Product/finance: immediate or scheduled changes, supported provider treatment, refunds/credits, over-quota controls. |
| Cancellation/reactivation | No customer cancellation endpoint. | Product/legal: effective date, period-end behavior, reactivation window, data retention and export/deletion policy. |
| GST and place of supply | No GST calculation. Existing procurement GST defaults are not reused for subscription tax. | Finance/compliance: tax classification/rate source, inclusive/exclusive pricing, CGST/SGST/IGST determination and compliance reference. |
| Invoice authority | No invoice is issued. | Finance/compliance: BID MI application or Razorpay authority, issuer legal identity, invoice numbering, required fields, PDF, credit-note and refund records. Avoid duplicate official invoices. |
| Legacy organization mapping | Existing `Organization.planId` is preserved; no subscription rows are created. | Product/finance: map each legacy tenant to paid, complimentary, internal or grandfathered status; authorize any customer communication/entitlement change. |
| Platform operations | No refund/trial extension controls. | Business/security: role boundaries, dual approval thresholds, audit requirements. |
| MRR/ARR/churn | No metrics shown. | Finance: recognized recurring revenue rules, annual/monthly normalization, pauses, discounts, taxes, refunds and churn definition. |
| Provider mode/secrets | No provider credentials or endpoints enabled. | Operations: test-mode account, server-only secret injection, webhook secret rotation, endpoint and retention policy. Live credentials require a separate explicit release approval. |

Approvals should be recorded with an owner, date and durable decision reference. Approved configuration must be versioned; changing a price creates a new `PlanPrice` version rather than mutating a referenced historical price.
