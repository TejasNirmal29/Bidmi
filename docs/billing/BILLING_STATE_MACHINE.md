# Core billing subscription state machine

## States

| State | Meaning in the internal billing ledger |
|---|---|
| `TRIALING` | Trial lifecycle is in progress. Creating a trial is blocked unless the approved policy defines eligibility and terms. |
| `PENDING_AUTHORIZATION` | Internal subscription intent exists; provider authorization is not yet verified and paid access must not be granted. |
| `ACTIVE` | Provider authorization/payment has been verified by a trusted server-side source. This state alone does not change the existing organization plan in Phase 1. |
| `PAST_DUE` | A renewal/payment issue is persisted. Grace-period duration and resulting access restrictions are pending policy approval. |
| `SCHEDULED_CANCELLATION` | Cancellation is requested but not yet effective. Timing and reactivation are pending policy approval. |
| `CANCELED` | Cancellation is effective and terminal. A later purchase creates a new subscription record. |
| `EXPIRED` | Entitlement period ended. This state is terminal; procurement data is retained. |

## Allowed transitions

| From | Allowed next states |
|---|---|
| `TRIALING` | `PENDING_AUTHORIZATION`, `ACTIVE`, `CANCELED`, `EXPIRED` |
| `PENDING_AUTHORIZATION` | `ACTIVE`, `CANCELED`, `EXPIRED` |
| `ACTIVE` | `PAST_DUE`, `SCHEDULED_CANCELLATION`, `CANCELED`, `EXPIRED` |
| `PAST_DUE` | `ACTIVE`, `SCHEDULED_CANCELLATION`, `CANCELED`, `EXPIRED` |
| `SCHEDULED_CANCELLATION` | `ACTIVE`, `CANCELED`, `EXPIRED` |
| `CANCELED` | none |
| `EXPIRED` | none |

Repeating the current state is an idempotent no-op and does not increment `version`. Re-subscription after `CANCELED` or `EXPIRED` creates a separate record.

## Transition guards and persistence

- Every transition is validated by `transitionSubscription` before persistence.
- Any transition to `ACTIVE` requires `providerAuthorizationVerified: true` and the complete approved `CommercialPolicy` object. Evidence must come from a verified webhook or server-side provider fetch, never a browser status or query parameter. A bare approval boolean from request input is not accepted.
- `TRIALING -> ACTIVE` also requires that the approved policy actually enables a complete trial. No customer trial route is implemented in Phase 1.
- The lifecycle service requires a non-empty idempotency key and expected version. The repository uses a tenant-scoped row lock and compare-and-set update, then inserts status history in the same transaction.
- A repeated idempotency key returns the persisted current state; stale expected status/version fails with a concurrency error.
- The database prevents multiple current core subscriptions for one organization and duplicate provider identifiers.
- Payment state is separate from subscription state. Payment rows start `PENDING`; only a verified provider result may move a payment to `SUCCEEDED`. A payment implementation and processor are deferred.

## Entitlement behavior

The current application derives entitlements from `Organization.planId`. Phase 1 does not change that assignment and does not backfill subscriptions for existing tenants. A future approved bridge must update the existing plan through an audited transaction and preserve history. The effect of `PAST_DUE`, trial expiry, cancellation, downgrade over-quota, retention, and resubscription remains disabled/pending until policy is approved.
