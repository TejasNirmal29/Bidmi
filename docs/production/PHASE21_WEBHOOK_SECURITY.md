# Phase 21 — Razorpay Webhook Security

## Implemented and locally verified

- POST-only route at `/api/v1/billing/webhooks/razorpay`, conditionally mounted before the global JSON parser.
- Exact raw `application/json` body, capped at 256 KiB; SHA-256 HMAC verification with `X-Razorpay-Signature` and timing-safe comparison.
- Required, validated `X-Razorpay-Event-Id`; durable PostgreSQL inbox, duplicate-event idempotency, leases/retry processing, and quarantine for unsupported or malformed events.
- Webhook sync fetches authoritative provider subscription/payment state, checks subscription/payment identity and tenant mapping, persists sanitized payment snapshots, and performs subscription/payment/history/audit updates transactionally. Provider data is not trusted merely because a request traversed the tunnel.
- Current webhook secret is mandatory. Optional previous secret is accepted only with an explicit UTC expiry and only until that expiry. No previous secret is configured locally.
- The guarded runtime keeps provider and webhook processing disabled; no bypass for development or unsigned events.

The Phase 21 changes enforce a Test Mode Key ID prefix and bounded secret rotation. The isolated backend suite passed 196/196 tests, including signature, inbox, idempotency, and provider synchronization coverage. This is mocked/local evidence, not an actual Razorpay delivery.

## Event selection supported by the current code

| Razorpay event | Handler support | Local effect after provider reconciliation | Entitlement behavior |
|---|---|---|---|
| `subscription.authenticated` | Supported | Fetch and map authoritative subscription state; pending/authenticated maps according to provider status | No activation solely from event; policy gates remain required |
| `subscription.activated` | Supported | Synchronize authoritative state; active maps to ACTIVE | Entitlement remains gated by approved commercial policy and entitlement bridge |
| `subscription.charged` | Supported | Reconcile subscription and associated payment; persist payment and monotonic billing period | Only an eligible, verified paid state can progress; guarded runtime does not activate |
| `subscription.pending` | Supported | Provider status maps to PAST_DUE | No new entitlement grant; recovery requires provider-confirmed state and policy |
| `subscription.halted` | Supported | Provider status maps to PAST_DUE | No new entitlement grant; manual/provider recovery may be required |
| `subscription.cancelled` | Supported | Provider status maps to CANCELED | Existing access follows approved cancellation policy; no policy is assumed |
| `subscription.completed` | Supported | Provider status maps to EXPIRED | Entitlements must follow approved expiry policy |
| `subscription.paused` | Unsupported | Would be durably quarantined as unsupported | Do not subscribe in Dashboard until a PAUSED state and transitions are implemented |
| `subscription.resumed` | Unsupported | Would be durably quarantined as unsupported | Do not subscribe in Dashboard until resume transitions are implemented |
| `payment.failed` | Supported | Fetch payment and subscription; persist failed payment; subscription status is reconciled | No entitlement activation; retry/grace behavior awaits policy |

The implementation also supports `payment.authorized` and `payment.captured`. Do not configure pause/resume events because the subscription state model does not represent them. Event availability varies by account and must be confirmed in Razorpay Test Mode documentation/dashboard before operator setup. Razorpay's official webhook guidance requires a reachable HTTPS URL and distinguishes Test from Live configuration; its event reference lists the pause/resume events, which the application currently cannot process safely: [Razorpay webhook validation](https://razorpay.com/docs/webhooks/validate-test/), [Razorpay subscription webhook events](https://axisbank-docs.razorpay.com/payments/subscriptions/plugins/woocommerce/webhook-events/).

No Razorpay webhook was delivered in this phase. Tunnel mapping, external reachability, Dashboard event configuration, retries under provider delivery, and reconciliation against live Test Mode provider state remain unverified.
