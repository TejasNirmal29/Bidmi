# Phase 8 Procurement Tier Capability Matrix

The approved identity mapping is TRIAL→TRIAL, BASIC→SILVER, BUSINESS→GOLD, ENTERPRISE→DIAMOND. This maps plan identity only. The resolver is not connected to production authorization; existing `IravyaProcurementSubscription` checks remain authoritative. DIAMOND has no database/client support in this checkout.

No DIAMOND enum/API migration was added. Although the isolated database was available, the current legacy quota/offer-level consumers do not define a complete fail-closed DIAMOND behavior, the operational rules are not approved, and Prisma generated-client files already have extensive pre-existing dirty changes. Generating a client would overwrite that work. Exposing the new enum before coordinating those consumers risks an unintended grant or a runtime failure; keep the schema/API value pending.

| Capability | TRIAL | SILVER | GOLD | DIAMOND | Evidence / decision |
|---|---|---|---|---|---|
| Legacy request quota | Confirmed legacy quota: 5/month | Confirmed legacy quota: 15/month | Confirmed legacy quota: 25/month | None | Existing persisted `monthlyRequestLimit` governs; no new Core quota approved. |
| Offer levels | Confirmed legacy L1 | Confirmed legacy L1 | Confirmed legacy L1+L2 | None | Existing legacy subscription sync policy. Mapping does not assign these to future Core cohorts. |
| Vendor-name visibility | Legacy flag/policy is enforced | Legacy flag/policy is enforced | Legacy flag/policy is enforced | None | Exact new-plan defaults and exceptions require approval. |
| Catalog eligibility/default catalog | Persisted assignments and active catalog items enforced | Same | Same | None | Per-tier catalog availability and default catalog require approval. |
| Buyer requests, details and attachments | Existing active legacy subscription gate | Same | Same | None | Existing server checks; future bridge must preserve route-level and object-level checks. |
| Offer selection and PO creation | Existing access/tier/lock checks | Same | Same | None | New-tier level and downgrade semantics require approval. |
| Storage, users, vendors, sourcing breadth | Not specified by tier evidence | Not specified | Not specified | Not specified | Do not infer from Core plan or “Diamond.” |
| Support/SLA, analytics, integrations | Not specified | Not specified | Not specified | Not specified | Business decision required. |

### Categories

- **Confirmed existing capabilities:** persisted legacy quota, offer-level filtering, configured vendor-name visibility, catalog assignment checks, active/date checks, request/attachment/offer/selection gates, and transactional quota/selection protections.
- **Proposed only:** the fixed mapping of Core identities to tier labels. It does not activate access or define quota/feature values.
- **Business decisions required:** new cohort quotas; trial duration/eligibility; offer levels; visibility; catalogs; storage/users/vendors; analytics/integration/support; downgrade/grace behavior; legacy precedence; and DIAMOND semantics. DIAMOND does not imply unlimited access.

The old PLATINUM value and records must remain readable and behaviorally stable until a separately approved transition. Do not map PLATINUM to DIAMOND or mutate persisted tiers.
