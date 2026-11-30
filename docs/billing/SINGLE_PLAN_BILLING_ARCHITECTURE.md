# Single Plan Based Billing Architecture

## Decision

BID MI has one commercial subscription per organization, selected from the existing `Plan` catalog and managed by the existing `Organization.planId`, `PlanPrice`, `OrganizationSubscription`, shared Razorpay adapter, webhook processor, verification, renewal/cancellation lifecycle, Buyer billing portal, and Platform billing administration area.

Iravya Procurement is functionality within BID MI. It must not have a second price list, provider subscription, checkout, payment/invoice ledger, or billing portal. Core payment events can affect only the single BID MI organization subscription. The existing `IravyaProcurementSubscription` row is legacy entitlement/configuration data, not a second paid subscription.

## Current implementation facts

- `Organization.planId` references `Plan`; `planToFeatures` converts existing Plan booleans into the authenticated organization feature set.
- Existing Core fields cover vendor portal, RFQ, bid submission, negotiations, budget, purchase orders, approval workflow, analytics, reminders, audit, access controls, and MFA.
- Existing Core billing adds a durable `OrganizationSubscription` with a one-current-subscription-per-organization constraint and Core-owned price/payment/history. Core billing does not automatically rewrite legacy `Organization.planId` assignments.
- The historical Prisma schema and provider-operation ledger include an `IRAVYA_PROCUREMENT` product discriminator from the earlier add-on exploration. This correction does not remove that persisted enum/ledger shape or rewrite its history; it creates no Procurement checkout path. Future code must reject new Procurement subscription-create operations, while any existing rows require read-only inventory and an approved compatibility policy before cleanup.
- The Buyer billing portal and Platform billing admin screen are already the shared billing surfaces.
- `IravyaProcurementSubscription` separately stores operational access status, tier, request quota, catalog assignment and vendor-name visibility. Procurement code reads this record in active-subscription/offer/catalog gates. It has no payment/provider mapping.
- Current repository plan seeds include Business and Enterprise; there is no Basic seed entry. The Plan schema/API/admin UI support platform-managed plan definitions. Actual persisted plan inventory was not queried.

## Target boundaries

```text
Organization.planId -> Plan + approved feature flags/limits
                   -> one OrganizationSubscription -> approved PlanPrice
                   -> shared Razorpay checkout, verified webhooks,
                      payment history, invoicing and lifecycle management

Iravya Procurement features -> approved BID MI plan entitlement contract
                            -> legacy IravyaProcurementSubscription compatibility
                               only until an approved transition is designed
```

The organization plan determines which newly approved feature set is available. Core entitlement code remains the authority. A verified Core payment can activate or change only the approved Core subscription state; it must not imply an unapproved feature grant. No Procurement checkout service, route, price, or plan is introduced by this correction.

## Feature mapping approval boundary

The public BID MI website lists Basic, Business, and Enterprise and describes standard BID MI functions. It does not document a plan-by-plan entitlement for the Iravya catalog/sourcing/service-request module. The current Plan model also lacks an explicit Iravya-specific entitlement flag and Procurement-specific quota fields. Therefore this implementation does not assign Iravya Procurement to a tier, set its limits, grant access from a Core plan, or change existing plan flags.

Once the product owner approves the plan/feature matrix, implement it additively in the existing Plan model, Platform plan management, authenticated feature context, server-side service gates, and Buyer UI. New flag defaults must be false. Keep the legacy entitlement check as a compatibility path until a separately approved and tested cutover preserves each affected organization's actual access and configuration.

Reference: [BID MI plan and feature page](https://www.raccainfotech.com/bid-mi), reviewed 2026-10-26. It lists the three plan names, but the Iravya Procurement module-to-plan mapping remains unspecified.

## Approval gates

No prices, feature assignments, quotas, legacy plan conversions, plan changes, entitlement activations, Razorpay test execution, or live charging are approved by this Phase 5 correction. Prices continue to come only from approved Core `PlanPrice` records and the existing Core commercial-policy gate.
