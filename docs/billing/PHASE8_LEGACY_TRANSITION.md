# Phase 8 Legacy Procurement Transition

## Compatibility behavior retained

`IravyaProcurementSubscription` remains the current Procurement access source. Active/effective legacy rows retain their stored tier, quota, catalog assignment and visibility behavior even if Core status changes. Missing, suspended or elapsed legacy rows continue to be denied under current checks; an active Core plan does not silently grant fallback access. No Core event converts, expires, extends, or overwrites a legacy record. Legacy reads stay read-only, including repeated configuration GET requests.

This fail-preserving policy is compatible with current behavior; it is not a new approved precedence policy for eventual cutover. Custom/manual cohorts and historical `PLATINUM` rows are retained as-is.

## Adapter status

The pure mapping/resolver at `backend/src/modules/iravya-procurement/corePlanTierMapping.mts` is present and unit tested, but is not wired into authorization. No adapter flag or database compatibility mutation was added in Phase 8. Wiring a flag alone would be unsafe because policy for quotas/catalogs/visibility/offer levels and legacy precedence is missing, and the database/API does not represent DIAMOND yet. Do not use a raw env flag as a grant mechanism.

## Safe future adapter design

1. Read the organization’s canonical plan and trusted, current Core subscription/payment evidence server-side.
2. Read legacy row first; preserve its current effective decision exactly.
3. Only evaluate Core-derived capability when there is no applicable legacy row and an approved, versioned capability configuration is complete for every required dimension.
4. Default flag off. Require a durable approval reference, schema readiness, policy version, and successful synthetic DB/E2E coverage; absent any input, return no Core-derived grant.
5. Emit audit events for decision source and policy version without copying/mutating the legacy subscription.
6. Roll out by synthetic cohort first, then approved customer cohort with monitoring, rollback reader compatibility, and customer-impact plan.

## Preconditions before cutover

Read-only inventory of actual legacy cohorts; signed precedence/customer-impact and communication decision; approved capability matrix; DIAMOND additive schema and all consumer compatibility; tested forward migration/restore; duplicate/cross-tenant authorization tests; support and downgrade policy; release approval. No automatic migration or entitlement cutover is authorized by the fixed plan mapping.
