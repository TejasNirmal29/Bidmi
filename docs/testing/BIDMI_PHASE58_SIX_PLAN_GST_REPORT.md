# BID MI Phase 58 — Six Plan and GST Report

**Run date:** 2026-11-03  
**Scope:** Local billing code, six plan mapping gates, proposed price configuration, GST arithmetic, and available local validation. No deployment, shared database, or external provider operations were performed.

## Verdicts

| Area | Verdict | Evidence / limitation |
|---|---|---|
| Six plan local mapping support | **PARTIAL** | Six mapping descriptors, draft pricing, release preflight, provider verification checks, and checkout-control validation now recognize all six combinations. No approved prices or provider Plan IDs were supplied or verified. |
| Subscription GST | **PARTIAL / CHECKOUT BLOCKED** | Exact-paise exclusive-tax helper and tests exist. Tax is not wired into subscription creation, recurring collection, or invoice issuance. Checkout and release preflight now fail closed on that missing capability. |
| Buyer price presentation | **BLOCKED** | The six amounts remain proposed; tax applicability and customer-specific treatment are unresolved. No draft GST totals are shown as approved payable prices. |
| Server / deployment | **NOT VERIFIED — SERVER ACCESS REQUIRED** | No authorized server access or read-only server evidence was available. Local state cannot establish deployed revision or configuration. |
| Razorpay Test Mode | **NO-GO** | No external calls were made. Credentials, six provider Plan IDs, provider verification approval, webhook routing, and commercial/tax approvals were not verified. |
| Production | **NO-GO** | Deployment, database, invoice compliance, pricing approval, tax policy, and provider testing remain unverified or incomplete. Live Mode remains unauthorized/disabled. |

## Existing implementation found

- Billing already has `Plan`, versioned `PlanPrice`, organization subscriptions, payments, webhook events, and `BillingInvoice` records. Plan prices use integer minor units, unique `(planId, interval, version)`, unique provider Plan IDs, approval state, and effective dates. Subscriptions retain a reference to their price version; this supports historical price preservation.
- The invoice model stores subtotal, optional tax, total, tax breakdown, billing snapshot, payment link, and tenant-scoped relations. The billing ports define tax-calculator and invoice-issuer interfaces, but there is no concrete tax calculator or invoice issuer. The port documentation explicitly says the initial billing implementation has no GST calculation.
- Razorpay subscription creation references a provider Plan ID. Checkout payment verification compares the provider payment amount against the approved plan amount. No additional GST amount is calculated or reconciled in that path. Plan verification checks provider plan amount/currency/period against the local approved base amount.
- Organization records have company address/state and GST number fields, and the policy schema has tax/invoice approval fields. These fields do not establish a tax classification, place-of-supply decision, tax applicability, compliant invoice issuer, or a working billing tax service.
- This billing implementation is distinct from Iravya Procurement GST. Procurement's GST Inclusive/Exclusive controls and tax-rule records were not modified.

## Six proposed mappings and calculations

Prices supplied for Phase 58 are stored in the draft proposal source as INR **base amount in paise**, GST excluded, unapproved, and without Razorpay Plan IDs. The calculations below are arithmetic verification only; they are not an approved customer charge or a statement that 18% applies to every buyer.

| Mapping | Base (₹) | Proposed GST at 18% (₹) | Arithmetic total (₹) | Draft / approved state |
|---|---:|---:|---:|---|
| BASIC_MONTH | 10,000 | 1,800 | 11,800/month | Proposed / unapproved |
| BASIC_YEAR | 1,20,000 | 21,600 | 1,41,600/year | Proposed / unapproved |
| BUSINESS_MONTH | 20,000 | 3,600 | 23,600/month | Proposed / unapproved |
| BUSINESS_YEAR | 2,40,000 | 43,200 | 2,83,200/year | Proposed / unapproved |
| ENTERPRISE_MONTH | 30,000 | 5,400 | 35,400/month | Proposed / unapproved |
| ENTERPRISE_YEAR | 3,60,000 | 64,800 | 4,24,800/year | Proposed / unapproved |

The tax helper uses integer/BigInt minor-unit arithmetic and nearest-paise, half-up rounding. For the six supplied prices, the exact products have no fractional paise. It requires an approved tax policy reference, an established applicability decision, currency, and tax classification before it returns a result. The helper is intentionally not connected to checkout or invoice persistence until those policies and the operational path are approved and implemented.

## Changes implemented

- Added centralized required mapping descriptors for BASIC, BUSINESS, and ENTERPRISE monthly/yearly intervals.
- Updated release configuration preflight to require exactly six approved, valid, unique provider mappings. It rejects missing entries and extra price entries.
- Updated Test Mode checkout status to report six mappings and fail closed on missing, duplicate, extra, or invalid mappings. Added an explicit blocker for missing GST collection and authoritative tax invoice support.
- Updated the Platform Admin provider verification path to require exactly one approved policy mapping per interval, six total mappings, unique valid Razorpay Plan ID shapes, and a matching provider plan amount/currency/period. No external provider request was run in this task.
- Added a pure subscription-tax calculation helper and tests. Updated fixed plan proposals to the user-supplied INR base prices, GST excluded, marked proposed/unapproved. These proposals are not provider plan records.
- Updated Platform Admin Test Mode control copy to say six plan mappings.
- No Prisma schema or migration was added. No migration was applied. No production or shared subscription/pricing record was changed.

## Provider and tax handling decision

The current BID MI flow uses a single recurring amount on a Razorpay Plan and verifies payment against that amount. It has no separate customer-specific tax collection step or authoritative GST invoice workflow. The Razorpay plan API describes a recurring item amount; its documented request does not establish a supported mechanism in this integration for calculating variable GST from buyer jurisdiction/exemption and reconciling a compliant tax invoice. See [Razorpay Create a Plan](https://razorpay.com/docs/api/payments/subscriptions/create-plan?preferred-country=IN).

Therefore neither a base-price plan with an assumed automatic tax add-on nor a gross-price plan was configured. A gross plan would bake a fixed tax assumption into the recurring charge, which is unsafe before applicability is resolved. The code now prevents Test Mode checkout activation and release preflight from passing until an approved, implemented tax collection and invoice path exists. Razorpay was not contacted; no Plan IDs or provider responses are claimed.

## Database, invoices, and migration requirements

- Database inventory is **NOT VERIFIED** because no authorized disposable PostgreSQL connection was provided for this run; no shared database was accessed.
- Existing invoice columns can hold base/tax/total and JSON tax/billing snapshots, but no issuer/numbering implementation is wired. Historical invoice snapshots are not changed by this work.
- No migration is required for the code-only helper or mapping validator. A later integration may require a migration if the approved tax policy, classification, supply treatment, invoice snapshots, or refund/credit-note reconciliation cannot be represented by existing columns. Determine this after an approved invoice and tax design; do not apply a migration to a shared database.
- Finance must approve each of the six base prices, interval and renewal terms. The authorized tax owner must approve rate applicability, classification, state/place-of-supply treatment, CGST/SGST vs IGST rules, exemptions, invoice issuer/numbering, and refund/credit-note treatment. Platform Admin must approve plan records and provider mappings. Infrastructure must approve isolated Test Mode configuration and webhook routing.

## Verification evidence

| Check | Result | Count / exit |
|---|---|---|
| Focused billing unit tests (`subscription-tax`, fixed pricing, release preflight, Test Mode control) | **PASS** | 16 passed, 0 failed, 0 skipped; exit 0 |
| Backend TypeScript check | **PASS** | exit 0 |
| Backend production build | **PASS** | exit 0 |
| Frontend lint | **PASS** | exit 0 |
| Frontend production build | **PASS** | exit 0 |
| Prisma schema validation | **PASS** | exit 0; validation only, no database connection or migration |
| Full backend / disposable PostgreSQL integration suite | **NOT RUN** | No database integration run in this focused phase |
| Browser / production-bundle suite | **NOT RUN** | No buyer-facing price or checkout UI was changed |
| Razorpay provider tests or Dashboard/API verification | **NOT RUN** | No external calls authorized or made |
| Server/deployed migration status | **NOT VERIFIED** | Server access required |

## Remaining blockers and required next steps

1. Finance approval for six plan prices, billing intervals, recurring terms, renewals, trials, cancellation, and plan-change behavior.
2. Tax-owner approval for 18% rate applicability, classification, customer location, exemptions, CGST/SGST versus IGST, and invoice compliance. The supplied 18% is not treated as universally applicable.
3. Implement a server-side approved-tax decision and recurring provider collection mechanism that results in exactly the approved payable amount. Maintain integer-paise amount verification and avoid double collection.
4. Implement and test authoritative invoice issuance and payment reconciliation with immutable base/tax/total and customer tax snapshots, refunds/credit notes, retries, tenant isolation, and duplicate webhook protection.
5. Approve six internal price versions and create/verify six Razorpay Test Mode Plan IDs only after external testing authorization. Do not reuse guessed or synthetic IDs.
6. Configure isolated Test Mode credentials and HTTPS webhook ingress in secure infrastructure secret storage; verify signature, replay handling, renewal/failure/cancellation and entitlement behavior with synthetic customers and disposable PostgreSQL.
7. Obtain authorized read-only deployment access before reporting server revision, schema, services, or environment configuration.

Until these are complete, proposed prices remain draft-only, Test Mode checkout remains blocked, Live Mode stays disabled, and production is **NO-GO**.
