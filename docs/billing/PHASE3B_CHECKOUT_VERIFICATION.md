# Phase 3B Checkout and Verification

## Core checkout sequence

1. Existing authentication and Buyer tenant context resolve the organization and actor.
2. Existing Buyer permission middleware requires `PROCUREMENT_ADMIN` for subscription mutations and private billing records.
3. The DTO accepts only an internal plan code and interval; the client cannot submit an organization, amount, currency, or provider plan ID.
4. The server resolves an active internal Plan and its current approved PlanPrice and validates the full commercial policy.
5. A durable provider operation is reserved with organization/product/operation/idempotency scope and a request fingerprint.
6. Existing current/pending subscription checks and idempotent recovery prevent duplicate creation. An ambiguous Razorpay write is not retried as a new provider create.
7. The Razorpay adapter is callable only when explicitly approved test-mode configuration and credentials are present.
8. The provider subscription reference is persisted and returned with the operation ID and test key ID. The internal subscription remains pending authorization.
9. The frontend opens Checkout only from this server result; a browser modal dismissal is not treated as payment failure.

## Trusted verification

The callback is not trusted as payment evidence by itself. The backend checks the Razorpay HMAC signature, looks up the expected subscription using the authenticated organization, fetches the provider subscription and payment, verifies IDs, relationship, exact internal approved amount and currency, and accepted statuses, then writes payment evidence and lifecycle history under a tenant-scoped transaction. Repeated verification is idempotent. Provider lookup or persistence failure leaves the record pending and permits a controlled retry/reconciliation.

The payment record is not an entitlement mutation. Existing `Organization.planId` and current feature/quota code remain authoritative. Core events do not mutate Iravya Procurement records.

## Limits

No live Razorpay calls were made. No merchant test credentials, approval reference, approved commercial price/policy, or legacy customer mapping was assumed. Thus the implementation is structurally test-mode gated but checkout execution remains unavailable until those inputs and the exact test environment are approved. Full deployed-app startup with enabled credentials was not exercised.
