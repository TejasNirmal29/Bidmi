# Phase 6 Checkout Flow

Phase 6 reuses the Core checkout preview, idempotent provider operation, Razorpay Checkout authorization, server callback verifier, webhook inbox, reconciliation and Buyer billing portal. The public catalog does not create checkout state. Checkout remains disabled unless the test provider gate, approved complete commercial policy, organization billing mapping, and approved/enabled entitlement bridge all pass.

The callback is not authoritative: server HMAC/provider subscription/payment identity, tenant, amount, currency, status and effective period checks are required. The persisted Core subscription/payment state is committed before a gated activation bridge is called. Duplicate callbacks use durable payment and activation idempotency. No live or test provider request was performed during this phase.
