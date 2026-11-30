# BID MI Fixed Plan Architecture

## Product contract

BID MI has one customer subscription per organization, selected from the fixed identities `BASIC`, `BUSINESS`, and `ENTERPRISE`. Prices and plan feature/limit values remain platform-managed, effective-dated database configuration with approval evidence; plan identities are not customer-created. A Core subscription is the sole Razorpay subscription and payment lifecycle. The existing `Organization.planId`, `Plan`, quota/feature resolution, Core billing service, webhook/verification/reconciliation, Buyer billing portal, and Platform billing area remain authoritative.

Procurement tier mapping is now explicitly approved by the product request: Core trialing subscription -> `TRIAL`; active Basic -> `SILVER`; active Business -> `GOLD`; active Enterprise -> `DIAMOND`. Scheduled cancellation retains the effective tier only through its still-valid paid period. Pending authorization, past due, canceled, and expired Core states do not resolve a paid tier. The resolver uses verified server-side subscription state and period end; browser claims are never trusted.

## Safe rollout boundary

The mapping resolver is pure and tested, but it is not yet a Procurement authorization fallback. Existing `IravyaProcurementSubscription` remains the compatibility authority until a reviewed, additive representation and customer-impact rollout exists. In particular, Prisma currently has `PLATINUM` and no `DIAMOND` enum value. No implicit PLATINUM-to-DIAMOND conversion, quota, industry/catalog assignment, vendor visibility, or request-limit policy is inferred. The approved tier names do not by themselves approve those operational limits or legacy changes.

No legacy rows are converted, overwritten, expired, or deleted. Core payment activation does not mutate Procurement access in this phase. There are no separate Procurement prices, subscriptions, payments, invoices, checkout, or portal.

## Fixed plan management

The Platform Admin plan area manages existing plan records, feature flags, limits, and approved prices. It is restricted to the existing Platform Super Admin role. Customer-facing plan cards are read-only and use `/api/v1/billing/catalog`; only effective plans and server-approved prices/terms are shown. New plan creation is now restricted by the API and editor to the three canonical identities; the Create action appears only for a missing identity. Existing plan metadata remains editable through the authorized internal screen and audit path. Changes to prices, policy, and entitlements remain approval-gated.

## Plan catalog discrepancies

The public [BID MI page](https://www.raccainfotech.com/bid-mi) lists Basic, Business, and Enterprise, advertises Basic as a 30-day trial with 25 vendors/1 super admin/3 employees/25 GB, Business with 1,000 vendors/3 super admins/10 employees/50 GB and 24-hour support, and an Enterprise configuration with dedicated 8/5 support. It also describes a register -> select plan -> Razorpay -> login journey.

Repository seed currently contains Business and Enterprise only; no Basic seed or authorized live plan inventory was verified. Seed Business uses 1,000 vendors/2 super admins/10 employees/50 GB, `supportTier: 48h`, and `featurePurchaseOrders: false`, while the website says 3 super admins, 24-hour support, and purchase orders. Enterprise seed has unlimited limits, 8x5 support, purchase orders, and white label, but that is not a full approved cross-plan feature matrix. The website's Basic 30-day trial is not the current app policy: default trial and checkout policy is disabled/pending. The page gives no numerical prices. These differences require product/commercial approval and synchronized website/backend catalog updates; do not silently change seeds or current plan records. The external CMS and CTA source are not in this repository.

Website feature copy is not an approved complete entitlement/limit specification. Publish pricing only after approved DB catalog and commercial policy agree; the public endpoint returns no invented fallback price or limits.

## Route map

| Journey | Route | Access and authority |
|---|---|---|
| Landing | `/` | Public marketing entry; repository landing page. |
| Pricing/selection | `/plans?planCode=...` | Public read-only approved catalog. |
| Buyer login/MFA | `/auth/buyer-login`, MFA continuation | Preserves sanitized same-app `/buyer/billing` return and selected plan/interval. |
| Buyer billing | `/buyer/billing` | Existing Buyer billing permission; server revalidates tenant, plan, price, commercial policy, operation idempotency, and checkout state. |
| Provider callback | Existing checkout verification API | Signature/provider/payment/tenant checks precede internal activation. Browser callback is not activation evidence by itself. |
| Buyer application | Existing Buyer module routes | Existing plan context and feature/tenant authorization. Procurement remains on legacy compatibility gates pending rollout. |
| Platform billing | `/platform/billing` | Existing Platform Super Admin role, audited operations. |
| Platform plans/organizations | Existing Platform routes | Existing authorization and plan-management workflow. |
| Vendor and Iravya Vendor | Existing vendor routes | Vendor-scoped permissions; no Buyer billing or Platform controls added. |

No self-service registration/onboarding route was found in the inspected Buyer auth flow. The safe flow therefore ends at authenticated Buyer billing; organization creation and eligibility remain existing Platform/admin operations until product onboarding is implemented and approved.

## Architecture boundaries

1. Entitlements: existing organization plan resolver, feature flags, and quota service.
2. Subscription lifecycle: Core billing domain and repositories.
3. Provider: Razorpay test-mode adapter behind explicit approval gates.
4. Verification: trusted server-side provider lookup, HMAC verification, tenant checks, amount/currency checks.
5. Procurement compatibility: persisted legacy records remain in force; pure mapping resolver is available for tested evaluation only.
6. UI: public catalog, Buyer billing, Platform billing; no add-on billing surfaces.

## Approval gates

Commercial prices/intervals, trial enrollment and duration, taxes, invoice issuer/ownership, plan limits/features/support terms, trial provisioning, live catalog availability, test-mode provider calls, and legacy entitlement cutover each require their corresponding existing policy and operational approvals. The plan-to-tier names are approved; per-tier quota/catalog/vendor-visibility values and the compatibility cutover are not specified by that mapping.
