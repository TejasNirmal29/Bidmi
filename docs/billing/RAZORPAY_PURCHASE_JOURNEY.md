# Razorpay Core Purchase Journey

## Boundary

This is one Core BID MI subscription journey. Procurement has no separate provider plan or checkout. No Razorpay calls were made for this phase and live mode remains disabled unless separately configured and approved.

## Sequence and evidence

1. Buyer authenticates and has existing billing-management permission.
2. Server derives organization from authenticated context.
3. Server reloads active plan and selected target plan/interval from internal catalog.
4. Effective `PlanPrice` must match approved commercial policy, including amount, currency, provider plan reference and approval reference.
5. Complete renewal/cancellation/tax/invoice/trial policy and explicit Razorpay test-mode gate are validated.
6. A durable idempotent provider operation is reserved. Ambiguous provider writes are recovered/reconciled; the creation write is not blindly retried.
7. Checkout authorization returns only minimum necessary public key/subscription data.
8. Browser callback is sent to backend verification. It never activates a plan by itself.
9. Server validates HMAC, trusted provider subscription and payment identities, tenant, amount, currency, status, and effective period; persisted lifecycle/payment writes are transactional/idempotent.
10. Existing entitlement bridge runs only on persisted active subscription plus succeeded payment and approved/enabled bridge policy. It changes the organization plan atomically with audit evidence.
11. Verified webhooks and reconciliation provide the durable asynchronous recovery path.

## Failure and retry

Pending or ambiguous provider creation remains in the operation ledger for recovery and reconciliation. Invalid signature, mismatch, foreign tenant, unsupported provider status, and unapproved policy fail closed. Payment failure or an activation blocker does not grant plan features. Duplicate verified callbacks use durable payment/idempotency constraints and the activation bridge's stable idempotency key.

## Readiness

Public catalog and buyer selection are implemented, but checkout remains gated by approved commercial policy, test credentials/approval, customer mapping, and enabled/approved entitlement bridge. There is no evidence here of an external Razorpay test subscription rehearsal. Do not infer deployment or live provider state from local code.
