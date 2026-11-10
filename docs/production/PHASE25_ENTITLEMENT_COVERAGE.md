# Phase 25 — Entitlement coverage

## Implemented

- The buyer onboarding transaction opts only new self-service buyer organizations into `billingEnforced=true`. Existing organization rows retain the migration default `false` and their prior behavior.
- New organizations receive an internal plan whose product feature flags and limits are closed. The creation path rejects a missing or non-closed plan.
- Phase 24's central resolver still requires approved price configuration and verified subscription/payment evidence before returning paid features. The trial resolver still requires a complete approved policy and an unexpired trial.
- The authentication middleware denies product access for enforced organizations without effective entitlement while allowing billing and security recovery paths. Login claims carry `billingEnforced`, `hasBillingAccess` and organization status; Buyer navigation routes blocked users to Billing.
- Existing subscription and entitlement domain tests pass in the isolated suite.

## Incomplete inventory

This phase did not audit every alternate route and action for feature/quota enforcement. RFQs, quotations, POs, vendor/employee creation, uploads/downloads, reports, integrations, organization settings, notifications and procurement add-ons still need a systematic route/action/quota matrix with cross-tenant tests. Current route gates are not proof of complete endpoint coverage.

Data remains preserved when entitlement expires; this phase does not add deletion or downgrade cleanup. Billing does not become usable for checkout until approved prices, provider gates and Test Mode Plan mappings are configured.
