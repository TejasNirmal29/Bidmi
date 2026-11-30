# Phase 2C — Razorpay Integration Readiness

## Scope and safety

Phase 2C adds a test-only webhook ingress path to the existing Express application and introduces explicit ownership on shared provider-operation records. It does not initiate a Razorpay API call, create a provider customer or subscription, charge a payment, or enable live mode. The webhook route is absent by default.

The route can be mounted only when all of the following are set: `BILLING_RAZORPAY_WEBHOOK_ENABLED=true`, `BILLING_PROVIDER_MODE=razorpay_test`, `BILLING_RAZORPAY_TEST_APPROVED=true`, a nonempty `BILLING_RAZORPAY_TEST_APPROVAL_REF`, valid test API credentials/configuration, and at least one webhook secret. Startup then verifies the durable inbox table, event-ID unique index, expected columns, and quarantine enum before accepting requests. Live mode is rejected by this gate.

`app.mts` mounts the route before `express.json`. Route-local raw-body parsing verifies the exact signed bytes, applies a strict body limit, validates the signature and event envelope, and persists the verified event in the durable inbox before acknowledging it. Duplicate event IDs receive the idempotent duplicate response; invalid signatures are not persisted. A bounded, single-process worker drains the inbox after the server starts and is stopped with a bounded drain on shutdown. Lease expiry permits later recovery if shutdown interrupts work.

The assembled ingress middleware ordering is exercised with Express and the same route-mount helper used by the app. The production app process was not launched with billing enabled; no credentials or approval reference were supplied. Application startup checks, live deployment wiring, proxy behavior, and external Razorpay delivery therefore remain unverified.

## Product ownership

`BillingProviderOperation.product` is an enum with `BIDMI_CORE` and `IRAVYA_PROCUREMENT`. Its idempotency key is scoped by organization, product, operation type, and caller key. Existing rows are additively assigned `BIDMI_CORE`. Provider object uniqueness remains scoped to provider mode and object ID. The core operation service supplies `BIDMI_CORE`; reconciliation stops and marks other product records operator-required until an add-on reconciler exists.

The webhook inbox is a shared provider-event inbox with globally unique Razorpay event IDs. Its synchronizer currently resolves only persisted Core subscription identifiers. Unknown or mismatched objects are quarantined and cannot be resolved from browser input. There is no persisted Procurement provider subscription/customer mapping or product resolver, so Procurement webhook events must remain quarantined.

Core `BillingCustomer`, `OrganizationSubscription`, `PaymentTransaction`, and `BillingInvoice` are Core-owned. They are not reused to represent Procurement charges. Procurement retains its existing `IravyaProcurementSubscription` lifecycle and needs approved provider ownership and add-on billing records before it can process charges.

## Migration

The additive migration `20261026120000_billing_product_ownership` creates the product enum, adds the defaulted discriminator, and replaces the old provider-operation idempotency index with a product-scoped index. Existing operation rows are preserved and default to Core. It was applied only to the fresh isolated PostgreSQL 18.1 database. `prisma migrate status` reported 79 migrations found and the isolated database up to date.

The separate pre-existing `20261019130000_bidmi_owned_procurement` migration changes request statuses and drops Procurement callback/outbox tables and columns. It was not changed here, but it was included when building the fresh empty isolated database. That does not demonstrate safety for an existing database. Production migration remains gated on a reviewed backup, data inventory, and explicit confirmation that dropped integration state is no longer needed.

## Checkout readiness

Core provider abstractions and persisted operation reservation exist, but a customer-facing checkout orchestration/UI and an approved, chargeable `PlanPrice` mapping are not available. Default commercial policy is non-chargeable. Phase 2C therefore prepares safe webhook processing and ownership boundaries; it does not make test checkout ready to use.

## Verification

See `PHASE2C_SECURITY_TEST_REPORT.md` for exact tests and skipped coverage. No production or staging database, provider credentials, live endpoint, customer records, or payments were accessed.
