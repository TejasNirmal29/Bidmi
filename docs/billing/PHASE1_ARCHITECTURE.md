# BID MI billing foundation — Phase 1 architecture

**Status:** implemented as an additive, non-chargeable foundation. Razorpay calls and customer/admin routes are not enabled.

## Fit with the existing application

- Core subscriptions relate to existing `Organization` and `Plan` records. Existing `planLimits`, `orgContext`, authentication, buyer/platform roles and plan administration remain the entitlement authority.
- The lifecycle service does not write `Organization.planId`; legacy plan assignments and current access are unchanged. There is no migration backfill, price seed, customer seed, or subscription seed.
- `IravyaProcurementSubscription` is an independent procurement add-on and is not referenced by any core billing model or service.
- Currency values use integer minor units for billing records. `PlanPrice` can exist as an unapproved draft with no amount, but the repository requires an approved amount, provider plan reference, and effective date before creating a pending subscription.

## Data ownership

| Entity | Purpose |
|---|---|
| `BillingCustomer` | One billing identity per organization; optional unique Razorpay customer reference. |
| `PlanPrice` | Versioned price per existing plan and interval; unapproved until explicitly configured. |
| `OrganizationSubscription` | Core organization lifecycle, provider reference, period/trial dates, idempotency and optimistic version. |
| `SubscriptionHistory` | Append-only status changes and per-subscription idempotency keys. |
| `PaymentTransaction` | Provider payment ID, amount/currency snapshot, status and idempotency key. |
| `BillingInvoice` | Immutable billing snapshot, invoice number, totals and tax breakdown; tax values are not calculated in Phase 1. |
| `WebhookEvent` | Signature-verified event inbox metadata/payload, unique provider event ID and processing state. Webhook intake is not yet mounted. |
| `BillingAuditLog` | Organization-scoped billing actions and safe structured details. |
| `ReconciliationRun` | Durable run status and mismatch counters; provider reconciliation is not yet scheduled. |

The migration adds composite foreign keys so subscription, payment and invoice rows cannot reference a different organization's billing customer/subscription. It adds a PostgreSQL partial unique index permitting one current subscription per organization, per-organization idempotency uniqueness and globally unique provider identifiers.

## Service boundaries

`backend/src/modules/billing` separates:

- `domain/subscription-state.mts`: pure validated transition graph and provider authorization guard.
- `domain/commercial-policy.mts`: typed/Zod policy shape, an explicit all-pending default, and an activation blocker function.
- `ports/billing-ports.mts`: existing entitlement, subscription persistence, Razorpay provider, tax, invoice issuance and webhook processing contracts.
- `services/subscription-lifecycle.service.mts`: scoped lifecycle orchestration and optimistic version checks; it never changes entitlements.
- `repositories/billing.repository.mts`: PostgreSQL transaction, organization advisory lock, approved-price check, single-current-subscription check, idempotent create, row lock, compare-and-set version update and same-transaction history insert.

Phase 1 intentionally does not implement a Razorpay HTTP client, browser checkout, webhook HTTP route, tax calculator, invoice numbering/PDF authority, mail triggers, customer/admin endpoints, or a plan-assignment bridge. These require Phase 2+ and/or decisions in `COMMERCIAL_DECISIONS_REQUIRED.md`. No Razorpay SDK/dependency was added.

## Security and concurrency

- The billing repository uses the existing unscoped Prisma client only for raw SQL with explicit `organizationId` predicates. Platform jobs may use platform-scoped repositories later; customer routes must derive organization ID from the authenticated actor, never request data.
- Organization subscription creation is serialized with a transaction-scoped PostgreSQL advisory lock. The partial unique index is a second line of defense.
- Create and payment requests have organization-scoped unique idempotency keys; provider customer/subscription/payment IDs and webhook event IDs are unique.
- Lifecycle transitions require an expected version; the repository locks the tenant-owned row and atomically writes status and history. Repeated same-state transitions return without incrementing the version.
- Any transition to `ACTIVE` requires verified provider authorization and an explicit approval context. Trial creation/conversion additionally depends on the trial policy decision; Phase 1 has no route or worker that can synthesize trial approval.
- A future webhook route must verify HMAC over the raw request bytes before persisting a `WebhookEvent`; no webhook route currently exists.

## Rollout posture

The migration is additive and contains no DML/backfill. It must be rehearsed on an isolated test database before any deployment. The catalog is empty, checkout defaults off, and legacy subscriptions are not synthesized. Production schema migration, provider credentials, webhook activation, tax/invoice issuance and live charging are outside this Phase 1 change.

Phase 2 can safely begin with a server-side Razorpay adapter, signature verification and mocked/test-mode contract tests. End-to-end test-mode subscription creation still requires a test account, test credentials and an approved test price/provider plan mapping. Commercial approval is required before any checkout can be enabled; live charging remains a separate explicit gate.
