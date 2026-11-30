# Phase 5 Release Readiness — Single Plan Based Billing

## Current status: NO-GO for plan-based Iravya entitlement cutover

One BID MI Core subscription, one Core price catalog, shared Razorpay infrastructure, one Buyer billing portal, and one Platform Admin billing area remain the billing architecture. No separate Procurement paid billing system or checkout is in scope.

New reservations in the shared Razorpay provider-operation store are now restricted to `BIDMI_CORE`. The old `IRAVYA_PROCUREMENT` discriminator remains in persisted schema for backward compatibility and reconciliation of historical rows; it is not a supported new billing product.

The code currently manages Core plan entitlements through `Plan` and `Organization.planId`. Iravya Procurement remains protected by persisted legacy subscription/tier/quota/catalog checks. Changing those checks now would either change current access or require invented feature mapping and limits, so this phase leaves them intact.

## Required before plan entitlement integration

1. Approve Basic, Business, Enterprise feature mapping for the Iravya catalog/service-request/sourcing module, including request quotas, catalog assignment, offer tiers, vendor visibility, and behavior for organizations with existing active legacy rows.
2. Confirm actual Core `Plan` inventory and organization assignments from authorized read-only data; repository seeds currently include Business and Enterprise only, while the public page also lists Basic.
3. Approve who can change plan entitlements and require auditable approval evidence for feature activation.
4. Design additive Plan fields with disabled defaults and test existing Core/JWT/API/UI behavior. Do not add prices or features as a side effect of migrations.
5. Build a non-destructive compatibility rollout that preserves every legacy row and current access; do not auto-convert legacy organizations or synthesize paid subscriptions.
6. Close the eight historically skipped database billing tests using an isolated migrated database and run authenticated Buyer/Platform browser workflows using synthetic organizations/users.
7. Inspect `_prisma_migrations`, affected rows, dependent objects, retention requirements, backups and restore procedures in each target environment before any deployment involving `20261019130000_bidmi_owned_procurement`.
8. Complete fresh TypeScript, Prisma, lint, regression, browser and production-build checks; get separate approval for Razorpay test-mode execution. Live mode remains separately gated.

## Allowed now

Documentation, read-only audit, architecture planning, and non-destructive tests are allowed. Do not alter plan values, assign plans, change legacy subscription rows, run destructive migrations, call Razorpay, or claim the add-on migration's deployment status without environment evidence.
