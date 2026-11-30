# Procurement Feature Integration

## Goal

Expose BID MI and Iravya Procurement functionality as features of the same Basic, Business, or Enterprise organization plan. Use the existing Core entitlement pipeline and the existing Buyer/Platform surfaces. Do not add an add-on purchase lifecycle.

## Existing Core feature flags

| Capability | Current Plan flag | Status |
|---|---|---|
| Vendor portal | `featureVendorPortal` | Existing Core feature. |
| RFQ management | `featureRfq` | Existing Core feature. |
| Bid submission | `featureBidSubmission` | Existing Core feature. |
| Negotiations | `featureNegotiations` | Existing Core feature. |
| Budget management | `featureBudget` | Existing Core feature. |
| Purchase orders | `featurePurchaseOrders` | Existing Core feature. |
| Approval workflow | `featureApprovalWorkflow` | Existing Core feature. |
| Analytics, email, reminders, audit, RBAC, MFA, branding | Existing corresponding `Plan` flags | Existing Core feature/limit contract; some flags are documented as reserved or not enforced. |

These fields already flow through `resolveOrgPlanContext` to Buyer sessions and existing feature checks. The Phase 5 correction leaves their values and behavior untouched.

## Iravya Procurement module features

The Iravya module adds organization service requests, assigned industry catalogs, monthly request quotas, external sourcing/quotes, offer-tier eligibility, and vendor-name visibility. These are currently enforced with `IravyaProcurementSubscription.status`, `tier`, `monthlyRequestLimit`, `catalogIndustries`, and `allowVendorNameVisibility`. There is no one-to-one field mapping from these entitlements to the existing Core Plan flags.

| Plan | Iravya Procurement module mapping |
|---|---|
| Trialing effective BID MI subscription | TRIAL |
| Basic paid and effective | SILVER |
| Business paid and effective | GOLD |
| Enterprise paid and effective | DIAMOND |

The product owner has approved the tier identity mapping in the final SaaS billing requirement. It does not specify Iravya-specific catalogs, request quotas, offer tiers, or vendor-visibility behavior. A pure trusted-subscription resolver is implemented, but the mapping is not wired into authorization and no legacy record changes as part of this phase.

## Safe implementation sequence after approval

1. Approve each module feature, quota, catalog, offer-tier and visibility value for the named mapped tiers, including exceptional legacy organization behavior.
2. Add `DIAMOND` and only required entitlement fields additively with safe defaults; keep current rows and organization assignments intact.
3. Return approved fields through existing organization plan context and Platform plan management with audit evidence.
4. Gate server operations through trusted effective Core subscription and existing entitlement context; never trust browser plan/tier claims.
5. Preserve the current legacy subscription row and access under a reviewed precedence rule. Do not silently reduce or broaden access.
6. Verify tenant isolation, quotas, vendor sourcing, offers and Core billing before any cutover.

No new database migration, plan assignment, legacy conversion, or Procurement access change is implemented. The mapping identities are approved, but representation, operational limits, and transition policy remain unresolved.
