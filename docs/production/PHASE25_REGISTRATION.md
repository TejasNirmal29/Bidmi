# Phase 25 — Buyer registration and email verification

## Implemented

- `POST /api/v1/auth/customer-registration` accepts a buyer owner, password and organization profile. Registration is opt-in through `CUSTOMER_REGISTRATION_ENABLED=true` and is off by default. Invalid flag values fail closed.
- Passwords use the existing bcrypt service and the established password complexity rules; verification tokens use 256 random bits, are stored only as SHA-256 hashes, expire after 24 hours, and are carried in the URL fragment so browsers do not send them in HTTP requests or referrers.
- `POST /customer-registration/resend` rotates the token and returns the same generic response for unknown/completed registrations. `POST /customer-registration/verify` verifies email and creates the organization in one serializable transaction. Repeated verification within token lifetime returns the existing organization slug without creating duplicates.
- Registration and verification have separate bounded IP rate limits. Duplicate email responses are generic. Organization slugs are normalized and unique.
- Verification creates the buyer as `PROCUREMENT_ADMIN`, a billing customer, an audit record and a deduplicated in-app welcome notification in one transaction. The verification mail is delivered through the existing `MailService` and never contains a password.
- The pending-registration password hash is replaced with a sentinel after account creation. Expired, unconsumed staging rows are cleaned when a new registration starts.

## Safety gates and limitations

- The `CUSTOMER_REGISTRATION_ENABLED` default is `false`. SMTP was not contacted or verified. A delivery error leaves the pending registration retryable through the resend endpoint; there is no database-backed outbound email outbox/worker yet.
- Organization creation requires the `ONBOARDING_PENDING` internal plan installed by migration `20261028160000_customer_registration`. The service verifies that its feature flags are all false and every quota/storage limit is zero; otherwise it fails closed.
- Vendor self-registration is not enabled. Existing vendor accounts are tenant-bound `VendorMember` identities and vendor activation is controlled through the existing invitation/approval path; a public standalone vendor-tenant model would need a product decision.
- Duplicate-account checks do not impose a new global uniqueness constraint on existing users because current accounts are unique per organization. Existing email addresses receive no new registration email.
- No actual registration email was sent. Automated email retention and resend ownership remain operational decisions.

## Verification

Backend registration unit tests cover schema/password validation, hashed token persistence, transactional owner/billing/notification/audit creation, idempotent verification, and disabled-by-default behavior. Three corresponding Playwright cases are discovered; browser execution stalled before the first case reported and is recorded as unverified in `PHASE25_BROWSER_E2E.md`.
