# Phase 17 Payment Lifecycle Matrix — 2026-10-28

Evidence below is local source/test evidence only. The full backend suite passed **195/195** on a fresh disposable PostgreSQL cluster (2026-10-28). No Razorpay test/live account or external webhook was contacted.

| Scenario | Current behavior and test evidence | Phase 17 status |
|---|---|---|
| Checkout initiation | Server resolves approved plan/price, tenant, role and policy; persists pending subscription and provider-operation reservation before provider POST. Unit and database tests cover gating/idempotency. | Implemented; blocked by absent commercial approval in current config |
| Monthly / annual subscription contract | `total_count` serialized from approved interval policy; synthetic monthly/yearly tests and bounds validation. | Implemented and mocked |
| Subscription authorization | Webhook verifies event then fetches subscription; lifecycle state requires authoritative provider state. Database integration test covers auth state while entitlement policy remains pending. | Implemented and mocked/integration tested |
| Customer mapping | Authorization response's `customer_id` maps into organization-scoped billing row; database integration asserts mapping and rejects cross-tenant collision. | Implemented; provider-side customer reuse across later subscriptions is not established |
| Payment success | Provider payment is fetched; subscription identity, approved amount/currency and payment identity are checked; duplicate payment persistence is exercised by the durable-inbox integration test. | Implemented and integration tested |
| Payment failure / renewal failure | Status normalization and past-due transition rules are unit tested; webhook path records status and keeps entitlement gated by policy. No external renewal/failure cycle was run. | Local logic tested; provider round trip unverified |
| Renewal period advancement | Current period update checks monotonicity and writes idempotent history/audit; no external renewal run. | Local logic implemented; external behavior unverified |
| Cancellation | Immediate/period-end policy gate, provider confirmation and reconciliation paths have service tests. | Local mocked tests; no provider call |
| Expiration/completion | Provider status normalization and bounded transition rules are covered; no full expiration timeline was exercised. | Local state mapping only |
| Duplicate webhook | Unique event ID, enqueue replay, durable persistence, payment dedup and safe response tests. | Implemented and integration tested |
| Out-of-order webhook | Authoritative provider fetch and monotonic period/state rules reduce stale-event effects; no live delivery-order replay was performed. | Partial local coverage; external ordering unverified |
| Invalid signature | Raw-body HMAC router tests verify before queueing and return a safe rejection. | Implemented and mocked |
| Webhook retry | Persistence failure returns retryable response; durable inbox lease/retry/quarantine integration test passes. | Implemented and integration tested |
| Provider timeout / ambiguous POST | Subscription POST is not retried automatically; operation reservation becomes ambiguous, subsequent call requires reconciliation. | Implemented and tested |
| Definite create rejection / retry | A definite non-ambiguous provider rejection is persisted as failed. A later replay reserves a new operation key, bounded to three retries; ambiguous outcomes cannot enter this path. | Implemented with mocked regression; provider account behavior unverified |
| Reconciliation | Known provider state is reconciled; missing provider object ID becomes operator-required. Payment mismatch paths verify IDs/amount/currency. | Implemented and integration tested |
| Local/provider state mismatch | Mismatched payment/subscription and customer tenant mappings are quarantined; supported mismatch paths are tested. | Partial; no external mismatch rehearsal |
| Refund | Refund event processing and policy are not implemented; refund handling stays unsupported and cannot grant/revoke entitlements. | Unsupported / release blocker |
| Frontend callback | Signature and provider ownership are checked server-side; callback alone does not activate entitlements. | Implemented and unit tested |

## Not proven

This matrix does not prove real Razorpay authorization, recurring charges, renewal retries, cancellation timing, webhook delivery, provider deduplication, refund consequences, or entitlement readiness. Those require business approvals and an explicitly authorized provider test environment; none were available or used in Phase 17.
