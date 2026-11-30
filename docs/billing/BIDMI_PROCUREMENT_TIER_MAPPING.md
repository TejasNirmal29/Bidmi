# BID MI to Iravya Procurement Tier Mapping

## Approved product mapping

| Trusted effective BID MI state | Derived Procurement tier |
|---|---|
| Core subscription `TRIALING`, inside period, trial policy approved | `TRIAL` |
| Core plan `BASIC`, status `ACTIVE` or effective `SCHEDULED_CANCELLATION` | `SILVER` |
| Core plan `BUSINESS`, status `ACTIVE` or effective `SCHEDULED_CANCELLATION` | `GOLD` |
| Core plan `ENTERPRISE`, status `ACTIVE` or effective `SCHEDULED_CANCELLATION` | `DIAMOND` |
| Pending authorization, past due, canceled, expired, or ended period | No paid tier |

Implementation lives in `backend/src/modules/iravya-procurement/corePlanTierMapping.mts`. It is a pure resolver over trusted server inputs and performs no persistence. Unit tests cover all three paid mappings, approved trial gating, disallowed states, and elapsed periods.

## Not implied by the tier names

The request approves the tier identity mapping, but does not specify monthly request quotas, catalog count/assignment, included categories, vendor-name visibility, offer levels, trial duration, downgrade timing, or legacy exception handling. Those values must not be inferred from the old `TRIAL/SILVER/GOLD/PLATINUM` configuration or marketing copy.

Prisma's persisted tier enum currently contains `TRIAL`, `SILVER`, `GOLD`, `PLATINUM`; it does not contain `DIAMOND`. Existing application logic also assigns behavior and limits to those current values. There is no database or access-path change in this phase. A later additive migration and reviewed code rollout must add the new representation and define whether DIAMOND inherits any offer capabilities; no automatic conversion of existing PLATINUM records is safe without explicit cohort policy.

## Authorization and compatibility

The Core subscription lookup must be tenant-bound and sourced by trusted server logic. A verified callback alone is insufficient if the persisted subscription is not effective, its period has elapsed, or its payment is not succeeded. Client plan codes, statuses, and tiers are untrusted.

The derived mapping is not yet used as a fallback in Procurement authorization. Existing legacy `IravyaProcurementSubscription` records remain authoritative and unchanged. This avoids silent access changes while a read-only legacy inventory, quota/catalog mapping, communication plan, and rollback/retention controls are pending.

## Cutover requirements

Before wiring the resolver into authorization: add `DIAMOND` additively; agree limits/catalog/visibility/offer behavior; test every current authorization and quota path; inventory synthetic and authorized legacy cohorts read-only; preserve legacy rows and access under an explicit precedence rule; provide transactional idempotent audit history for any computed entitlement snapshot; and rehearse rollback. No backfill or shared migration is part of this phase.
