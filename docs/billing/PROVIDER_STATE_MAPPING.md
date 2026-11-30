# Provider State Mapping

| Razorpay subscription status | BID MI subscription status | Handling |
| --- | --- | --- |
| `created` | `PENDING_AUTHORIZATION` | Pending only; no entitlement change. |
| `authenticated`, `active` | `ACTIVE` candidate | Must still pass Phase 1 approval and verified authorization guards. Mapping alone never activates. |
| `pending`, `halted` | `PAST_DUE` candidate | Transition service must validate the current state and history. |
| `cancelled` | `CANCELED` candidate | Do not confuse scheduled cancellation with completed cancellation. |
| `completed` | `EXPIRED` candidate | Terminal provider completion. |
| Unknown | no mapping | Quarantine and reconcile; never coerce to a known state. |

Payment statuses remain separate from subscription status: `created`, `authorized`, `captured`, `refunded`, `failed`. Authorization is not settlement. Only captured payments are treated as successful payment evidence, and subscription activation still requires Phase 1 policy guards. An `ACTIVE` provider state is only a candidate signal; no code in this phase invokes the lifecycle service or entitlement port.

Webhook snapshots can be stale and events can arrive out of order. Before a conflicting state update, fetch authoritative provider state and compare against internal version/state through the lifecycle CAS API. The adapter's mapping utilities do not perform writes.

Razorpay event names included in the validation allowlist are `subscription.authenticated`, `subscription.activated`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`, `payment.authorized`, `payment.captured`, and `payment.failed`. The exact events enabled in the merchant account must be reviewed before configuration.
