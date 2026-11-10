# BID MI Phase 59 — Razorpay, GST, and Subscription Lifecycle

**Date:** 2026-11-03  
**Scope:** Focused local billing implementation and guarded backend regression. No external Razorpay operation, server access, production/shared database access, or deployment was performed.

## Gap analysis

- **Reusable:** Six mapping requirements and release checks; versioned `PlanPrice`; server-resolved checkout; tenant-bound subscriptions; `BIDMI_CORE` provider-operation ownership; signed raw-body webhook intake with duplicate event protection; subscription payment verification and entitlement activation; policy-gated trial enrollment; invoice snapshot columns and tax/invoice ports.
- **Missing:** A concrete subscription GST calculator/invoice issuer and invoice numbering/reconciliation flow. No approved decision for tax applicability, rate, classification, supplier GST details, place of supply, CGST/SGST versus IGST, invoice authority, refund/credit-note handling, or renewal treatment. Buyer UI has no approved tax breakdown.
- **Candidates:** Six operator-supplied Razorpay plan IDs and gross amounts are now recorded separately as `UNVERIFIED_CANDIDATE`. They are not approved policy mappings, DB records, or checkout configuration.
- **Application ownership:** Provider-operation records distinguish `BIDMI_CORE` from `IRAVYA_PROCUREMENT`, and Core subscription tables are separate. `PlanPrice` itself has no explicit product-owner column; its ownership is implicit in the Core billing path. The candidate list is explicitly labelled BIDMI, but this does not verify merchant account ownership.
- **Trial:** Existing support can record one approved free trial per eligible new organization, with start/end timestamps, expiry restriction, and separate paid checkout conversion. Current service requires `paymentMethodRequired=false` and does not silently create a paid provider subscription. A 30-day duration is technically supported, but no 30-day/card-free terms are approved.

## Candidate plan mappings

All amounts below are paise. The supplied Razorpay Plan amount is the gross recurring amount and already contains the proposed GST. **Do not add GST again.** IDs, account ownership, mode, and remote plan details remain unverified.

| BID MI mapping | Base | Proposed GST | Provider gross | Candidate Razorpay Plan ID | Status |
|---|---:|---:|---:|---|---|
| BASIC_MONTH | 1,000,000 | 180,000 | 1,180,000 | `plan_Tvc4oiPXLmRGAv` | UNVERIFIED_CANDIDATE |
| BASIC_YEAR | 12,000,000 | 2,160,000 | 14,160,000 | `plan_Tvc75n4yVR7qjF` | UNVERIFIED_CANDIDATE |
| BUSINESS_MONTH | 2,000,000 | 360,000 | 2,360,000 | `plan_Tvc97TN170jln4` | UNVERIFIED_CANDIDATE |
| BUSINESS_YEAR | 24,000,000 | 4,320,000 | 28,320,000 | `plan_TvcBEI2cTJOFAs` | UNVERIFIED_CANDIDATE |
| ENTERPRISE_MONTH | 3,000,000 | 540,000 | 3,540,000 | `plan_TvcE02k1frJswL` | UNVERIFIED_CANDIDATE |
| ENTERPRISE_YEAR | 36,000,000 | 6,480,000 | 42,480,000 | `plan_TvcGQZNV9Ss9Nc` | UNVERIFIED_CANDIDATE |

The candidate file is intentionally not imported by checkout or release approval logic. Existing provider verification, once explicitly authorized, must still compare the approved local mapping’s provider ID, amount, currency, and monthly/yearly period against the authenticated Test Mode account. No provider IDs were recreated or queried in this phase.

## Changes implemented

- Added `razorpay-plan-candidates.mts` with the six supplied IDs, BIDMI label, INR gross paise, base/tax split, and `UNVERIFIED_CANDIDATE` status.
- Added `splitInclusiveSubscriptionTax`, which derives a base and tax split from an already-gross amount using integer/BigInt paise math and residual tax so base + tax equals the original gross. It requires caller-established policy approval/applicability and classification. It is not connected to provider charging or invoice issuance.
- Added a checkout readiness dependency to Core checkout and Buyer catalog. The actual API composition leaves it false because a concrete GST collection/invoice path is absent. This is defense in depth against a stale/manual Test Mode enable record. The block occurs before subscription persistence or provider calls.
- Existing six-map release and Test Mode approval gates remain in place. No draft price was promoted to approved. No frontend price breakdown is advertised because the tax policy and prices remain unapproved.
- No Prisma schema/migration change was made. The guarded runner applied all 98 checked-in migrations only to its fresh disposable cluster; no shared or production database was touched.
- Files changed in this phase: `backend/src/modules/billing/domain/razorpay-plan-candidates.mts`, `backend/src/modules/billing/domain/subscription-tax.mts`, `backend/src/modules/billing/domain/subscription-tax.test.mts`, `backend/src/modules/billing/services/core-checkout.service.mts`, its test, `backend/src/modules/billing/services/customer-billing.service.mts`, and its test.

## GST and invoice status

- The inclusive split helper verifies the supplied gross plans. For example, ₹11,800 (1,180,000 paise) splits to base ₹10,000 (1,000,000 paise) and proposed GST ₹1,800 (180,000 paise), with payable total fixed at ₹11,800. It does not add a second tax amount.
- Equivalent exact results for all six candidates are tested. Rounding for non-integral paise cases uses nearest paise, half-up for exclusive tax and a rounded base/residual tax split for inclusive gross.
- **No GST invoice is issued.** Existing `BillingInvoice` can hold subtotal, tax, total, tax breakdown, and billing snapshot with tenant and unique payment relations, but there is no concrete issuer/numbering implementation. Supplier GST identity, customer tax classification and state, place of supply, applicable jurisdiction rule, authoritative issuer, and credit-note/refund policy remain unapproved. Therefore tax-invoice checkout gates remain closed.
- Razorpay subscription plan amount is a single recurring amount in the current implementation. The user-supplied gross candidates must be treated as already tax-inclusive if eventually approved; the separate tax split is accounting/invoice metadata, not a second charge. Do not assume provider-generated material is the authoritative GST invoice without Finance/tax approval and reconciliation design.

## Trial assessment

- **Capability:** A per-organization limit, trial duration, payment-method requirement, and post-expiry policy are represented in commercial policy. The repository transaction serializes enrollment per organization, checks eligibility, records `TRIALING` timestamps, and writes audit/history. The current path is limited to new organizations still on the internal onboarding plan and rejects a second enrollment once the approved count is reached.
- **30 days:** Supported by the duration field and covered by the existing synthetic trial service test. It is not enabled without a documented commercial decision.
- **Payment:** The enrollment service currently only permits a card-free trial (`paymentMethodRequired=false`), creates no Razorpay subscription, and requires an explicit later checkout for paid conversion. No automatic billing on trial expiry is implemented or approved. Expiry policy is `SUSPEND` only when explicitly approved; customer data is not deleted.
- **Status:** Trial remains BLOCKED by missing Finance/Platform Admin approval of eligibility, card-free/card-required terms, duration, expiration, and conversion/renewal behavior.

## Indian recurring-payment authentication note

RBI’s e-mandate framework sets a ₹15,000 threshold for subsequent recurring transactions without additional factor of authentication; the ₹1,00,000 exception is for specified categories (mutual funds, insurance premiums, and credit-card bill payments), not ordinary BID MI software subscriptions. RBI also retains pre-debit notification rules for recurring transactions. See the [RBI e-mandate circular (22 Aug 2024)](https://systemhealth.rbi.org.in/Scripts/FS_Notification.aspx_Id%3D12722%26fn%3D9%26Mode%3D0.html) and the [RBI publication describing the ₹15,000 threshold and limited exceptions](https://systemhealth.rbi.org.in/Scripts/AnnualReportPublications.aspx_Id%3D1409%281%29.html). Razorpay’s terms describe one-time AFA for mandate registration for card flows; see [Razorpay subscription terms](https://razorpay.com/terms/).

For these gross prices, BASIC monthly is below ₹15,000; BUSINESS monthly, ENTERPRISE monthly, and all yearly charges exceed it. Higher amounts may require additional customer authentication for each debit depending on payment method, issuer and applicable policy; they are not automatically impossible, but uninterrupted auto-debit must not be promised. Confirm exact accepted methods, AFA behavior, notification handling, retries and current limits with the authorized Razorpay account before external testing. This is a release-risk assessment, not legal advice.

## Verification results

| Verification | Result | Exact result |
|---|---|---|
| Focused Core Checkout with guarded fresh disposable PostgreSQL | PASS | 8 passed, 0 failed, 0 skipped; exit 0 |
| Full guarded backend suite with fresh disposable PostgreSQL | PASS | 282 passed, 0 failed, 0 skipped; exit 0 |
| Backend TypeScript check | PASS | exit 0 |
| Prisma validation | PASS | exit 0; validation only |
| Backend production build | PASS | exit 0 |
| Frontend lint | PASS | exit 0; no UI implementation was changed |
| Direct unguarded multi-file test attempt | ENVIRONMENT FAILURE, superseded by guarded run | 41 tests: 35 passed, 6 failed, 0 skipped; five webhook tests could not bind local ephemeral ports (`EACCES`) and the customer billing test lacked `DATABASE_URL`. All affected tests passed in the 282-test guarded run. |
| Frontend production build / browser suite | NOT RUN | No frontend source changes; no customer-visible GST display was added |
| Razorpay API/Dashboard provider verification | NOT RUN | External calls not authorized; no provider response is claimed |
| Server/deployment verification | NOT VERIFIED | Authorized server access not available |

## Remaining approvals and release decision

1. **Finance:** Approve six base prices, intervals, billing/renewal terms, and how a tax-inclusive provider gross is represented in the approved internal `PlanPrice` and customer display.
2. **Tax owner:** Approve GST applicability/rate by customer context, tax classification, supplier GST details, place of supply, CGST/SGST versus IGST, invoice issuer/numbering, refunds and credit notes.
3. **Platform Admin:** Approve exactly one versioned internal price per plan interval and its approval/effective dates. Keep proposed candidates distinct from approved configuration.
4. **Infrastructure/Finance:** Authorize external Test Mode verification; confirm isolated account credentials, account identity, six existing Plan IDs, amounts/intervals, webhook HTTPS route/signing secret, recurring-authentication behavior, invoice authority, and operational controls.
5. **Implementation:** Build the approved invoice/tax persistence transaction keyed to payment, immutable billing/tax snapshots, duplicate prevention, refund/credit-note reconciliation, and tenant tests before enabling checkout.
6. **Server:** Provide authorized read-only access for deployed revision/config/database status. Local files do not prove deployment.

**Six-plan mappings:** PARTIAL — candidates recorded; no approved or provider-verified mappings.  
**GST invoicing:** NOT IMPLEMENTED — fail-closed checkout retained.  
**Trial:** IMPLEMENTED BUT NOT APPROVED/ENABLED; card-free only in current service.  
**External Razorpay Test Mode:** NO-GO.  
**Production:** NO-GO. Live Mode remains disabled.
