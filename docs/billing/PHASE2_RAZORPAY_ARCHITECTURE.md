# Phase 2 Razorpay Architecture

## Scope and safety

Phase 2 adds a server-side Razorpay HTTP adapter, verification utilities, event envelope validation, and an injectable Express webhook router. `BILLING_PROVIDER_MODE` defaults to `disabled`. No checkout UI, subscription creation orchestration, invoice issuance, or entitlement mutation is wired into application routes. Razorpay writes are never automatically retried. The subscription create call requires an internal idempotency key, but the application still needs durable operation storage and recovery before calling it.

The Phase 1 `OrganizationSubscription` and subscription state machine remain the internal authority. `EntitlementPort` remains separate. Iravya Procurement is outside this module. A future production wiring must use an organization-scoped durable store and approved commercial policy before creating provider subscriptions.

## Modules

- `providers/razorpay/config.mts`: disabled/test/live mode and explicit live authorization gate.
- `razorpay-provider.mts`: typed HTTP adapter, Basic authentication, bounded timeouts, three bounded attempts for GET only, one attempt for writes, normalized safe errors.
- `signatures.mts`: checkout and webhook HMAC-SHA256 verification with timing-safe comparison and secret rotation.
- `webhook-envelope.mts` and `webhook-router.mts`: bounded raw-body parsing, signature before JSON decode, supported-event allowlist, event identifier validation, inbox processor port, duplicate-safe response.
- `status-mapping.mts`: explicit provider-to-internal state maps. Unknown states return null/unknown and must not be persisted as transitions.

The webhook router is intentionally not mounted by `app.mts`: there is no verified durable `WebhookEvent` inbox adapter, and the isolated Phase 1 database migration could not be run. Mount only after that store, rate limiting, production parser order, and DB integration tests are complete.

## Request idempotency and ambiguous provider writes

Razorpay API documentation does not establish a universal idempotency key for subscription creation. The adapter includes the internal key in a provider note and sends a correlation header, but neither is treated as a provider-enforced idempotency mechanism. On timeout or lost response, the caller must leave the internal record pending and reconcile before retry. No caller/orchestrator currently implements that durable flow, so provider write methods are not exposed through an application route.

## Sources

- [Razorpay create plan API](https://razorpay.com/docs/api/payments/subscriptions/create-plan/?preferred-country=IN)
- [Razorpay webhook guidance and raw-body verification](https://razorpay.com/blog/instant-payment-gateway-activation-india/)
- [Razorpay security checklist](https://razorpay.com/security/checklist/)
- [Razorpay subscription webhook events](https://axisbank-docs.razorpay.com/payments/subscriptions/plugins/woocommerce/webhook-events/)

The subscription API methods and signature formats must be rechecked against the current merchant-account API docs before live wiring; no external Razorpay account calls were made in this phase.
