# Phase 4B API Contracts

All paths below are under `/api/v1`. The Platform routes require authentication and the existing tenantless `PLATFORM_SUPER_ADMIN` role. Customer routes remain in the Buyer billing router and derive the organization from authenticated context.

## Buyer Core billing

| Method and path | Permission | Contract |
|---|---|---|
| `GET /billing/subscription?limit=&offset=` | Buyer `PROCUREMENT_ADMIN` | Existing organization plan/subscription/history plus bounded pending Core provider operation summaries. |
| `GET /billing/subscription/cancellation/preview` | Buyer `PROCUREMENT_ADMIN` | Read-only eligibility and non-sensitive cancellation blockers/effective timing. |
| `POST /billing/subscription/cancellation` | Buyer `PROCUREMENT_ADMIN` | Empty strict body; requires `Idempotency-Key`; server derives organization and gates provider/test policy. Returns provider-confirmed state only. |
| `POST /billing/subscription/change/preview` | Buyer `PROCUREMENT_ADMIN` | Strict internal `planCode` and `interval`; returns read-only feature/quota/policy comparison. |
| `POST /billing/subscription/change` | Buyer `PROCUREMENT_ADMIN` | Still blocked; no provider update or plan mutation is performed. |
| `GET /billing/subscription/change/pending` | Buyer `PROCUREMENT_ADMIN` | Reports that no approved execution/persistence model is enabled. |
| Existing `/billing/plans`, `/usage`, `/payments`, checkout, and verification endpoints | Existing permissions | Continue using the Phase 3B contract and server-owned organization/price/provider values. |

## Platform Core billing

All list routes accept strict `limit` (1–100), `offset` (0–100000), optional bounded `search`, and optional bounded `status` query fields. Values are parameterized; no user-selected SQL order is accepted.

| Method and path | Purpose |
|---|---|
| `GET /platform/billing/summary` | Aggregate Core customer, subscription, failure, pending-operation, discrepancy, webhook-attention, and legacy-assignment counts. |
| `GET /platform/billing/readiness` | Non-sensitive commercial, price, mapping, test-provider, webhook, and entitlement readiness blockers. |
| `GET /platform/billing/organizations` | Searchable organization plan and Core customer-mapping presence. |
| `GET /platform/billing/subscriptions` | Searchable/filterable Core subscription list; approved amounts only. |
| `GET /platform/billing/subscriptions/:subscriptionId` | Bounded Core subscription, history, payment, provider-operation, and audit detail. |
| `GET /platform/billing/operations` | Core provider operation summaries; provider object identifiers and idempotency material are omitted. |
| `GET /platform/billing/operations/:operationId` | Safe review detail for Core provider operation state and diagnostic codes. |
| `GET /platform/billing/payments` | Searchable/filterable Core payment ledger, including failures. |
| `GET /platform/billing/webhooks` | Safe processing metadata only; payload, event ID, and body hash are omitted. |
| `GET /platform/billing/reconciliation-runs` | Bounded reconciliation-run history and safe status/count/failure code. |
| `GET /platform/billing/audit` | Bounded Core billing audit action/entity records; details JSON is omitted. |
| `POST /platform/billing/reconciliation` | Strict `{ reason, limit }` body; platform super-admin only; test mode and server approval required; audited before and after; Core test-mode scope only. |

No public billing administration route exists. No request body can choose a tenant, amount, price, provider mode, or product scope for an action. Responses omit credentials, raw payloads, and unnecessary provider identifiers.
