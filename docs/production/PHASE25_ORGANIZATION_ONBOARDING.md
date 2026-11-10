# Phase 25 — Organization onboarding

## Buyer flow

After a buyer submits the verified registration link, a serializable Prisma transaction:

1. Checks the one-time registration hash and expiration.
2. Requires the active internal `ONBOARDING_PENDING` placeholder plan and verifies it has zero limits and no enabled product feature.
3. Creates an `ACTIVE` organization with `billingEnforced=true`, billing contact/profile fields and a unique slug.
4. Creates the email owner as a buyer `PROCUREMENT_ADMIN`.
5. Creates the billing customer, a deduplicated in-app welcome notification and an audit row.
6. Consumes the registration token and scrubs the staged password hash.

Any failure rolls back organization, user, billing customer, notification, audit and token consumption together. A retry after a lost response returns the already-created slug and does not create another organization. The frontend links the new owner to organization-scoped login and billing.

## Access state

The organization is not treated as a free trial. It has the internal `ONBOARDING_PENDING` plan, `billingEnforced=true`, and no subscription. The existing entitlement resolver therefore returns no product features. Billing, security, MFA and profile endpoints remain available according to the existing middleware allowlist. The buyer login UI and protected-route guard send an enforced tenant without billing access to `/buyer/billing`.

## Boundaries

- Vendor self-registration is not supported by this flow; vendors continue through tenant invitations and existing approval. Product-level standalone vendor tenant creation was not inferred.
- No organization switching or multi-organization owner UI was added.
- A platform-created organization still uses the existing provisioning flow and retains its prior billing enforcement value unless explicitly changed.
- Migration `20261028160000_customer_registration` is additive and has only been applied to a fresh disposable test database during verification. It was not applied to the preserved Phase 14 database or the database behind the earlier PID 19568 error.
