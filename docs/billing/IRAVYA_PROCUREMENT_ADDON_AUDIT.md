# Iravya Procurement Add-on Audit

> **Current Phase 5 correction:** “add-on” in this historical audit describes the prior implementation, not the approved commercial architecture. Iravya Procurement is not to have separate paid billing. Retain the existing subscription-shaped entitlement row as legacy compatibility data and use the single BID MI plan system after an approved mapping and tested transition. Do not create a separate Procurement checkout or remove current access checks yet.

## Current persisted model and lifecycle

`IravyaProcurementSubscription` is a separate, organization-scoped row with a unique `organizationId`. It stores `ACTIVE`, `SUSPENDED`, or `EXPIRED`, the feature tier (`TRIAL`, `SILVER`, `GOLD`, `PLATINUM`), request quota, catalog industries, default industry, vendor-name visibility, and start/end dates. It has no provider, customer, price, payment, invoice, refund, renewal, or lifecycle-history identifiers. Its organization foreign key cascades on hard deletion. The current database shape has no checks for nonnegative quotas or valid date order.

The add-on does not read or write the core organization subscription to grant access. Core plan changes do not automatically activate, suspend, or cancel it. The service’s tier and quotas are Procurement feature entitlements, not subscription prices. There is no source evidence of a monetary price or billing interval.

Buyer access to the subscription configuration endpoint calls `activeSubscription`, which upserts an absent row as an active `TRIAL` with a quota of 5, empty catalog selection, `startsAt=now`, and no end date. This is an implicit, indefinitely available default trial, not a checkout or verified payment. No buyer-facing activation or tier-change route was found. Platform super-administrators can manually configure status, tier, quota, catalog, dates, and visibility through the organization-scoped platform endpoint; that path uses the platform guard and writes an audit record of the configuration.

Effective status is derived in service policy. An active row becomes effectively expired when its start is in the future or its end is strictly earlier than the current time; equality at `endsAt` remains active. The derived expiry is not persisted and there is no expiry worker. Most feature operations gate on active status. Messaging list/send methods use organization-scoped requests but do not apply the same subscription-status gate; whether historic conversations should remain accessible after expiry requires a product decision.

## Workflow status

| Stage | Current implementation |
|---|---|
| Organization scoping | Present; organization unique key and buyer calls use authenticated organization context. |
| Eligibility | No distinct add-on eligibility or core-plan dependency rule found. |
| Purchase / checkout | Missing. |
| Payment verification / activation | Missing for provider payments. Manual platform configuration and implicit trial creation exist. |
| Feature access | Present in Procurement service checks, with the messaging-status discrepancy above. |
| Renewal / automatic renewal | Missing. |
| Cancellation / refund | No dedicated add-on cancellation or refund lifecycle found; admin can set a status. |
| Expiration | Derived in request-time policy, not persisted or scheduled. |
| Tax invoice / billing history | Missing. Procurement offer/PO amounts are procurement transaction amounts, not add-on subscription charges. |

The buyer UI shows the add-on as separate and directs an unenabled buyer to an account manager. The platform organization UI exposes manual status/tier/quota/catalog/visibility controls. There is no buyer marketplace, payment button, add-on billing history, renewal display, or cancellation flow.

## Tenant, admin, and payment security

Buyer routes are authenticated and require buyer-role authorization. Controllers pass the caller’s organization ID into the service. Procurement mutation permissions further require appropriate Procurement staff/admin permission. Cross-organization request lookups are scoped by tenant. Platform add-on configuration is protected by `requirePlatform`, which requires the platform super-admin identity and no organization membership, and the route targets a specific organization.

No payment callback can activate Procurement today because no Procurement provider identifier or payment activation path exists. Core webhook reconciliation resolves only Core subscription identifiers; unknown objects fail closed into quarantine. Frontend requests do not provide a supported add-on self-activation/tier mutation path. The GET-created trial is an existing server-side behavior, not a client-supplied paid activation.

Duplicate paid purchases cannot currently occur through an add-on checkout path because one does not exist. The unique organization row prevents multiple concurrent subscription rows but does not provide a purchase history or replacement lifecycle. Do not add an add-on provider mapping until product ownership, payment evidence, and idempotency are designed.

## Data integrity and operational risks

1. The buyer configuration GET creates a non-expiring active trial for organizations without a row. Trial eligibility, duration, quota, and access policy are unresolved.
2. Quota/date constraints are not enforced by database checks; validation is application-level and the dates are not visibly cross-validated in the platform DTO.
3. Expiry is derived only during selected service reads/writes; no durable transition or worker exists.
4. Messaging operations do not share the active-status check used by most other add-on operations; define historic conversation policy and align checks if required.
5. There is no provider/customer mapping, charge, renewal, cancellation, refund, invoice, or subscription-specific history.
6. The current Procurement migration `20261019130000_bidmi_owned_procurement` drops outbox/webhook tables and RIPL callback columns and rewrites request statuses. It must not be applied to a populated environment until operators review exact affected rows and confirm backups and retention needs.

## Phase 3A change

The Buyer subscription configuration GET is now read-only: a missing subscription returns an unconfigured empty configuration and repeated GETs do not create a row. The shared feature-access helper no longer upserts an implicit active TRIAL; missing subscription rows do not receive new default access. New trial creation remains disabled until policy is approved. Existing subscription rows, including active trials, are left intact and their entitlement fields are not converted or expired. The regression test confirms two GETs have zero subscription writes and an existing TRIAL remains unchanged.

This changes the former implicit-grant behavior for organizations that have no persisted row. Any deployment should identify those organizations and review customer impact first. No trial-start endpoint was added because duration, eligibility, quota, and post-trial behavior remain unapproved.
