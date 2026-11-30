# Phase 7 Procurement Entitlement Integration

## Approved mapping, gated activation

The approved identity mapping is effective Core trial -> TRIAL, BASIC -> SILVER, BUSINESS -> GOLD, and ENTERPRISE -> DIAMOND. The pure resolver in `backend/src/modules/iravya-procurement/corePlanTierMapping.mts` now requires an effective period, trusted verified activation, verified payment for paid states, and approved trial policy for a trial. It is unit-tested and accepts no browser-supplied plan/tier.

The resolver is not wired as an authorization fallback. The feature bridge remains disabled by default; no Procurement entitlement is activated from a Core subscription in this phase. Reasons: DIAMOND is not yet represented in the database/client contracts; the operational entitlements for it and other mapped tiers are unapproved; the legacy precedence policy is not approved; and no authorized disposable migration/database run was available. This is the deliberate fail-closed behavior, not a claim that cutover is complete.

## Authorization inventory

| Enforcement path | Current server check | Phase 7 status |
|---|---|---|
| Buyer subscription/config GET | Read-only legacy record/config; repeated GET does not upsert or extend trial. | Preserved. |
| Buyer catalog and request list/detail/create/update/submit | Central `activeSubscription(organizationId)` checks legacy status/date; catalog assignment and active catalog items are checked server-side. | Preserved; no Core fallback. |
| Monthly request quota | `monthlyRequestLimit` checked within transaction protected by organization-scoped advisory lock. | Preserved; no new tier limit invented. |
| Buyer offer visibility and vendor names | `toRequest` / `withCustomerPricing` filter available offer tiers and vendor names from persisted legacy tier/flag. | Preserved. |
| Buyer offer attachment/download/selection | Legacy status/date and tier checks; offer selection rechecks under subscription lock before PO creation. | Preserved. |
| Platform offer entry and files | Reads target organization's legacy tier/status and allowed visibility before save; attachment path checks active paid tier. | Preserved. |
| Platform subscription configuration | Existing Platform authorization and transactional legacy row update, quota defaults, visibility reset/audit behavior. | Preserved; remains compatibility administration, not a customer billing flow. |
| Tenant and user permission | Existing authenticated Buyer router, permission middleware on mutations, organization-scoped repository queries; Platform routes use Platform role gate. | No role changes. |
| Background jobs | No entitlement migration/activation job added; targeted search found no Procurement billing grant job. | No background cutover. |

## Future centralized evaluator requirements

Before activation, implement a server-only entitlement source resolver that reads the organization, effective persisted Core subscription, approved PlanPrice/period, trusted activation/payment history, and explicit versioned Procurement capability configuration. The flag must require both `BILLING_PROCUREMENT_ENTITLEMENT_BRIDGE_ENABLED=true` and a non-empty durable approval reference plus schema/policy readiness. A mere env flag must never invent quotas or catalogs.

The resolver must preserve an effective legacy row under its current rules. If no legacy row exists, Core-derived access can be returned only when every operational dimension is configured and approved: monthly requests, catalogs/default catalog, vendor-name visibility, offer levels, attachment behavior, and any supported module limits. Missing policy or unsupported DIAMOND must deny new grant with a safe blocker. Pending authorization, past due, canceled/expired periods cannot grant paid tiers. Do not silently fall back from a legacy record to Core access when the legacy record has expired/suspended until precedence is explicitly approved.

## Quota and downgrade behavior

No plan-specific Procurement quota or user/vendor/storage limit is implemented from the mapping alone. Existing request quota checks remain transactional. Any future downgrade must block new mutations over an approved limit without deleting requests, POs, vendors, offers, attachments, or audit history. Existing activity remains readable subject to the approved retention/access policy.
