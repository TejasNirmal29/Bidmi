# Phase 24 — SaaS onboarding

## Status: NOT IMPLEMENTED

The repository has buyer/vendor/platform login, password reset, MFA, platform-provisioned organizations, and buyer-team invitations. There is no public organization registration, email-verification token/route, or onboarding wizard. A public tenant creation endpoint must not use the current `Organization.status=ACTIVE` default because authentication currently resolves plan features independently of a paid subscription.

Do not enable self-service registration until organization lifecycle status, verified email, anti-abuse controls, approved initial entitlements, and notification delivery are designed together. Existing MFA, login throttling, and tenant isolation must remain in force.

## Verified work

- Organization profile editing now uses the existing tenant-scoped PO-branding endpoint.
- Organization admin is required to update it; staff/viewer do not receive the billing email in profile reads.
- Company type and billing email use an additive nullable migration; existing rows need no backfill.

See `PHASE24_ORGANIZATION_SETTINGS.md` and `PHASE24_E2E_TEST_RESULTS.md`.
