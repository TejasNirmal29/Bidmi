# Phase 11 DIAMOND Compatibility Review

## Current compatibility

The current PostgreSQL enum and Prisma enum `IravyaProcurementTier` contain `TRIAL`, `SILVER`, `GOLD`, and `PLATINUM`; they do not contain `DIAMOND`. The local fresh migration chain confirms that exact four-value enum. The plan-to-tier mapping is documented in code as `TRIAL→TRIAL`, `BASIC→SILVER`, `BUSINESS→GOLD`, `ENTERPRISE→DIAMOND`, but it is a pure mapping and does not authorize a persisted value or entitlement.

Current downstream comparisons still consume the old tier contract:

- Procurement request validation accepts only the four stored tiers.
- Subscription synchronization and offer-tier behavior include `PLATINUM` and its L1/L2/L3 offer mapping.
- Service quota defaults have a PLATINUM entry; there is no approved or coded DIAMOND limit.
- Platform Procurement UI uses the PLATINUM tier.
- Existing legacy records may depend on PLATINUM semantics; no automatic rename or conversion is safe.

Adding an enum label alone would not make these consumers compatible. If a DIAMOND row reached old validators, DTOs, UI, or quota/offer maps, it could be rejected or receive incomplete behavior.

## Impact and rollback

The additive PostgreSQL operation would be an `ALTER TYPE ... ADD VALUE 'DIAMOND'` plus matching Prisma/API type changes. It should not rewrite existing rows. PostgreSQL enum-value removal is not a routine rollback; after rollout, retain the unused label if code rollback is needed. Do not write DIAMOND rows until every deployed reader/writer can tolerate it. If a value has been persisted, maintain a compatible reader or use a separately approved audited forward correction; never map existing PLATINUM records to DIAMOND implicitly.

## Decision

No DIAMOND migration or schema edit was made in Phase 11. No entitlement activation, quota assignment, authorization fallback, PLATINUM conversion, or legacy row update was performed. The current plan mapping remains display/business identity only until all capability and legacy precedence decisions are approved.

Before a future additive migration, require approved quotas/request limits, catalog rules, visibility, offer tiers, support behavior, downgrade/grace semantics, legacy precedence, and test cohorts. Then add the enum value and client/API support behind non-granting behavior, test all existing PLATINUM paths, deploy compatible readers first, and enable any authorization change only in a separately approved release.
