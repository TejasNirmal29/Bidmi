# Cancellation and Plan Changes

## Cancellation

The protected Core cancellation preview reports the current state and policy blockers without mutation. The action requires an idempotency key, authenticated tenant context, existing billing authorization, a pending-or-active lifecycle candidate, complete approved cancellation terms, and explicit Razorpay test-mode configuration/approval. It reserves a durable provider operation before issuing one provider write. A replay reuses operation evidence; an ambiguous write is left for reconciliation and is never automatically repeated.

For immediate cancellation, BidMI requires a `cancelled` provider read-back. For period-end cancellation, Razorpay keeps the subscription `active` until the cycle ends and does not expose the accepted cancellation in `has_scheduled_changes` (that field describes scheduled plan updates). BidMI therefore requires a successful cancellation POST response bound to the same subscription and current paid-period end, followed by a matching read-back, before it records `SCHEDULED_CANCELLATION`. An ambiguous POST outcome cannot be recovered from an active GET alone and requires operator review of the POST evidence. The repository uses tenant-scoped locking/version checks and writes subscription history and audit evidence transactionally. No plan assignment, Procurement record, or Procurement entitlement is changed.

Cancellation timing, reactivation, refunds, data retention, and access at period end remain approval-gated. Provider API details should be checked against the current [Razorpay cancellation API documentation](https://razorpay.com/docs/api/payments/subscriptions/cancel-subscription/?preferred-country=IN).

## Plan changes

The read-only preview compares current and requested internal plan/interval information, feature differences, quota usage, approved target-price availability, and policy blockers. It does not calculate proration or credits, update provider subscription plans, reserve a provider write, or mutate organization entitlements. Downgrades with usage above target quotas identify manual non-destructive remediation; they do not delete data.

The protected execution endpoint remains disabled and returns an explicit blocker. Implementing execution requires approved effective-date/proration/refund rules, supported Razorpay plan-update behavior, a durable pending-change representation, idempotent reconciliation, and an approved customer-impact process.

## Separate product boundary

These routes operate on BID MI Core only. Iravya Procurement add-on subscription/trial/access and its customer records are untouched.
