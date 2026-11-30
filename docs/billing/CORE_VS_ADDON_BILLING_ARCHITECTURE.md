# Core BID MI and Procurement Billing Architecture

> **Superseded by the corrected Phase 5 single-plan decision.** The separate Procurement billing box and future paid add-on work below are historical audit context only. BID MI must use one `OrganizationSubscription` under Basic/Business/Enterprise. Do not build a Procurement price catalog, checkout, payment lifecycle, or billing portal. Preserve `IravyaProcurementSubscription` as legacy entitlement/configuration data until an approved compatibility transition exists. See `SINGLE_PLAN_BILLING_ARCHITECTURE.md` and `LEGACY_PROCUREMENT_COMPATIBILITY.md`.

## Ownership boundary

```text
BID MI core organization plan and entitlements
  Organization.planId -> Plan / existing feature quota logic
  BillingCustomer -> OrganizationSubscription -> PlanPrice
                                  |-> PaymentTransaction -> BillingInvoice

Iravya Procurement add-on
  Organization -> IravyaProcurementSubscription -> Procurement feature gates
  (provider customer, add-on price, payment, invoice, and lifecycle history TBD)

Shared infrastructure
  Razorpay HTTP adapter / signature verification / durable webhook inbox
  BillingProviderOperation(product) / reconciliation / audit primitives
```

The existing organization plan and entitlements remain authoritative for core features. The billing subscription domain records external payment lifecycle; it does not silently replace the organization’s legacy `planId` assignment. No paid subscription is backfilled for legacy organizations. Activation or plan assignment changes require approved internal orchestration and verified provider evidence.

Procurement remains a separate organization-scoped add-on, not an organization plan and not a Core subscription. Core customer/payment/invoice rows cannot be repurposed for add-on charges. Procurement eligibility, price, trial, renewal, cancellation, invoicing, and mapping are product decisions.

## Shared provider infrastructure

- Razorpay provider configuration has disabled, test, and live modes. Production Phase 2C webhook gate accepts test mode only and requires explicit approval metadata.
- Webhook ingress verifies raw bytes, then persists authenticated events to the durable inbox before acknowledgment. Duplicate provider event IDs are idempotent.
- The inbox is a shared event transport. Internal ownership resolution must use persisted provider IDs; browser fields never choose a product.
- Provider operation rows include typed `BillingProduct`; operation idempotency is scoped by organization, product, operation type, and idempotency key. Provider object IDs remain unique per provider mode.
- Current webhook synchronizer and reconciliation mutate Core records only. Procurement-owned or unknown IDs are quarantined/operator-required until a dedicated resolver and state machine are approved.
- Current Core `PaymentTransaction` has a composite subscription/organization foreign key, which prevents cross-tenant attachment but also means it is not a generic multi-product ledger.

## Responsibility boundaries

| Layer | Responsibility | Current status |
|---|---|---|
| Existing entitlement management | Core Plan and feature/usage checks | Reused; billing does not redefine these entitlements. |
| Core lifecycle | Validated subscription transitions, version and idempotency checks | Implemented for Core records. |
| Provider adapter | Typed Razorpay HTTP operations and signature helpers | Provider foundation exists; no customer checkout orchestrator. |
| Webhook transport | Raw-body verification, durable inbox, retry/lease worker | Mounted conditionally in app; disabled by default. |
| Core payment/invoice/tax | Core-only records and pending policy definitions | Data foundations exist; tax/commercial policy remains unapproved. |
| Procurement lifecycle | Existing add-on state and feature gates | Independent existing model; paid lifecycle not implemented. |
| Procurement reconciliation | Dedicated ownership resolver and provider state mapping | Missing; fail-closed operator path exists for non-Core provider operations. |

## Future extension contract

Before a Procurement checkout is introduced, add an explicit provider ownership mapping (provider mode, object type/ID, product, owning organization, and domain subscription ID), a Procurement-specific price and approval model, payment evidence records, idempotent lifecycle transition service, renewal/cancellation policy, invoicing/tax ownership, and audit/history rules. Add webhook and reconciliation tests proving that each product can mutate only its own records. Keep Core’s partial unique current-subscription constraint confined to `OrganizationSubscription`; it does not establish add-on ownership.
