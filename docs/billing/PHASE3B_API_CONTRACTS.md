# Phase 3B API Contracts

These endpoints expose BID MI Core billing only. They are mounted behind the existing authenticated Buyer router. Organization identity always comes from the authenticated actor; request bodies cannot select an organization, amount, currency, or Razorpay plan.

| Method and path | Permission | Purpose |
|---|---|---|
| `GET /api/v1/billing/plans` | Authenticated Buyer | Existing plans, current approved prices, feature flags, limits, and checkout availability. Provider plan IDs are not returned. |
| `GET /api/v1/billing/usage` | Authenticated Buyer | Existing plan usage and quota calculation. |
| `GET /api/v1/billing/subscription?limit=&offset=` | Buyer `PROCUREMENT_ADMIN` | Tenant's Core subscription and paginated status history. `404` means no subscription context. |
| `GET /api/v1/billing/checkout/:operationId` | Buyer `PROCUREMENT_ADMIN` | Tenant-scoped durable provider operation status. |
| `POST /api/v1/billing/checkout` | Buyer `PROCUREMENT_ADMIN` | Reserve/reuse an idempotent Core checkout operation. Requires the `Idempotency-Key` header. The body identifies only internal plan code and interval. |
| `POST /api/v1/billing/checkout/verify` | Buyer `PROCUREMENT_ADMIN` | Verify Checkout signature and authoritative provider subscription/payment state, then persist verified evidence. |
| `GET /api/v1/billing/payments?limit=&offset=` | Buyer `PROCUREMENT_ADMIN` | Tenant-scoped Core payment history. |

Pagination uses the existing validated query DTO (bounded limit, non-negative offset). Invalid DTOs are rejected by the shared validator. Authorization, validation, conflict, unavailable provider/policy, and not-found errors use the application's standard error response shape.

## Verification contract

The browser submits only `razorpay_payment_id`, `razorpay_subscription_id`, and `razorpay_signature`. The backend derives the organization and actor from authentication, resolves the pending subscription within that organization, verifies the HMAC signature, fetches both provider objects, checks their association and exact approved amount/currency, and applies payment/lifecycle changes transactionally. Replays use the provider payment identity and existing persistence constraints. A verification failure leaves the subscription pending; an unavailable provider returns a retryable error. No API in this phase assigns `Organization.planId` or changes Procurement access.

## Checkout gates

Checkout creation is available only if the organization has the required persisted provider customer mapping, a current approved PlanPrice matches the complete commercial policy, and test mode plus explicit approval metadata and test credentials are configured. The returned authorization contains the durable operation ID, provider subscription ID, and public test key ID needed by Checkout. Amount and provider plan selection remain server-owned. Ambiguous provider writes are recovered/reconciled; they are not automatically retried as fresh writes.

Live provider mode is not supported by these customer checkout endpoints. Missing commercial approvals fail closed.
