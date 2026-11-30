# Phase 6 Entitlement Activation

Core organization entitlements remain authoritative through `Organization.planId`, existing `Plan` flags, `resolveOrgPlanContext`, and quota services. The existing bridge is invoked only after trusted server verification and persisted active subscription/succeeded-payment state, and only when the feature flag and commercial approval permit it.

The product request now approves a pure mapping: effective approved trial -> Procurement TRIAL; active Basic -> SILVER; active Business -> GOLD; active Enterprise -> DIAMOND. `corePlanTierMapping.mts` enforces effective period and eligible status. It does not persist or change access. Procurement authorization continues using the legacy record until the additive schema representation (DIAMOND), limits, catalog/visibility behavior, legacy precedence and transition policy are approved and tested.
