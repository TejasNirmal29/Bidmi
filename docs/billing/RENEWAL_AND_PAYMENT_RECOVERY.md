# Renewal and Payment Recovery

## Event processing

The synchronizer consumes provider-verified webhook/payment facts through the existing durable inbox. `subscription.charged` is allowlisted. Payment evidence is inserted idempotently before a subscription transition is attempted, so missing commercial policy does not discard a legitimate provider payment record. The event/payment uniqueness constraints and inbox event identity protect replays.

A captured payment is accepted for lifecycle purposes only when the server-side provider result matches the internal subscription, approved price amount, and currency. Browser claims do not authorize a renewal. A failed payment is persisted as failed evidence and can move an active Core subscription to `PAST_DUE`; it does not directly change `Organization.planId` or Procurement access.

## Renewal period snapshots

A verified captured renewal may update `currentPeriodStart` and `currentPeriodEnd` from a typed provider snapshot. Updates must be valid and monotonic. A delayed older snapshot is ignored and audited. Period state and payment state remain separately recorded. A duplicate provider payment is not inserted twice.

## Recovery

`PAST_DUE -> ACTIVE` requires a verified captured renewal payment and a complete approved renewal policy. With policy pending, the captured transaction and policy-blocked audit evidence remain recorded while the subscription remains past due. No automatic charge, retry schedule, grace-period access change, notification, or restriction is implemented because those rules require approval.

## Failure and recovery operations

Provider creation/cancellation writes are durable operations. An ambiguous create/write is not retried automatically. Operators must use the existing operation reconciliation flow and provider evidence. Safe provider reads may be retried according to the adapter policy. Duplicate webhook deliveries are processed idempotently by the durable inbox.

## Explicitly pending

- Renewal cadence and provider period semantics for all product intervals.
- Retry schedule, grace duration, customer notifications, and access restriction during `PAST_DUE`.
- Whether a payment after cancellation/expiry reactivates or requires a new subscription.
- Refund, chargeback, credit note, and payment dispute handling.
- Customer support escalation and manual reconciliation authority.

No policy values are inferred from existing procurement or quota settings.
