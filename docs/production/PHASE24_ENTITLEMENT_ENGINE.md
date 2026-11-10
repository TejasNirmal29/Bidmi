# Phase 24 — Entitlement engine

## Status: OPT-IN ENFORCEMENT FOUNDATION IMPLEMENTED; ONBOARDING / FULL FEATURE AUDIT OUTSTANDING

Organizations have a new `billingEnforced` flag, defaulting to `false` so current tenants preserve behavior until an approved reconciliation. When explicitly enabled, authentication resolves an effective plan from a current subscription and its approved price mapping. Paid access requires an active current period and a provider payment record matching amount/currency. Trial access requires a current trial end date and a complete approved trial policy. Past-due access is denied unless the approved grace policy explicitly permits unrestricted access. Invalid/missing policy fails closed. Without effective access, product and file routes return 402; billing and account security routes remain reachable for recovery. Active entitlements use the effective plan features, and existing route-level feature/quota checks remain in force.

The trial expiry job uses the existing lifecycle transition service to version-check and persist `TRIALING → EXPIRED` with history. It runs every 15 minutes by default and can be disabled with `DISABLE_BILLING_TRIAL_EXPIRY_CRON=true`.

Self-service onboarding does not yet set `billingEnforced`, trial enrollment is not implemented, and no fully approved trial package is available. The new flag is intentionally not turned on for existing orgs. Before completion, wire verified onboarding to opt-in enforcement, inventory all feature/quota guards, define grandfathering and grace rules, and verify denied writes across all tenant routes.

Architecture remains one BID MI Core subscription with the existing Procurement tier mapping; do not introduce a second billing source.
