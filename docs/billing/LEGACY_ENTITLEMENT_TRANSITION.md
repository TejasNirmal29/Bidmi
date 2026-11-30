# Legacy Procurement Entitlement Transition

## Current records and preservation

`IravyaProcurementSubscription` is a legacy feature/access record containing organization, status, tier (`TRIAL/SILVER/GOLD/PLATINUM`), request quota, assigned catalog, visibility and date fields. It is not a Core paid subscription and has no provider/payment mapping. Existing rows and authorization behavior remain unchanged. Do not auto-convert rows to Core subscriptions, create synthetic financial history, or remove old checks.

## New approved mapping

Product policy now sets trial -> TRIAL, Basic -> SILVER, Business -> GOLD, Enterprise -> DIAMOND. A tested pure resolver derives this only from effective trusted Core subscription evidence. It is intentionally not wired as an authorization fallback. The stored enum lacks DIAMOND, and no quota/catalog/visibility/offer-level values or legacy precedence policy were supplied.

## Rollout plan

1. Take an authorized read-only inventory of legacy organizations, active access, usage/quota, catalogs, visibility, and active requests; do not export sensitive values unnecessarily.
2. Approve operational entitlements for each mapped tier and define precedence when Core-derived and legacy values differ.
3. Add `DIAMOND` and any required fields only through a reviewed additive migration with disabled/no-op defaults; preserve all rows.
4. Test authorization, period-end, delinquency, cancellation, upgrade/downgrade, payment failure, cross-tenant isolation, idempotency, audit, and rollback behavior with synthetic fixtures.
5. Roll out behind an explicit feature flag and cohort plan; keep legacy data available for audit/rollback.
6. Communicate customer impact and require an explicit approval before any existing row is altered or access changes.

The destructive `20261019130000_bidmi_owned_procurement` deployment status is unknown. Its disposable populated rehearsal and exact data-loss observations are in `PHASE3A_MIGRATION_REVIEW.md`. No shared migration or production data was accessed in this phase.
