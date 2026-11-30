# Phase 4A Lifecycle Architecture

## Scope and status

Phase 4A adds a guarded lifecycle foundation for BID MI Core subscriptions. It builds on the existing organization plan and entitlement authority, Phase 3B checkout, durable provider-operation ledger, webhook inbox, payment ledger, and reconciliation worker. Iravya Procurement add-on records and access remain independent and are not changed by Core lifecycle operations.

The code can record verified provider payment evidence, apply eligible internal state transitions, record monotonic provider period snapshots, and orchestrate cancellation only when policy and provider confirmation gates pass. Commercial policy defaults remain pending. No live Razorpay calls or charges are enabled by this work.

## Service boundaries

- **Entitlement authority:** `Organization.planId` and the existing plan/feature/quota system remain authoritative. The bridge is a separate opt-in service, disabled by default, requiring its own approved policy, approval reference, reason, captured payment, and idempotency key. There is no automatic subscription-to-entitlement caller.
- **Subscription lifecycle:** validated state machine and tenant-scoped repositories own internal state/version/history. Renewal recovery requires both verified captured payment and approved renewal policy.
- **Provider integration:** typed Razorpay adapter handles fetch, cancellation, and safe reads. Provider writes are reserved in the durable operation ledger. Ambiguous writes are never automatically replayed; reconciliation resolves known objects.
- **Payments and periods:** webhook synchronization records payment evidence before attempting a lifecycle transition. Captured payments must match the approved current price and currency. Provider periods advance monotonically; stale snapshots are ignored and audited.
- **Cancellation:** a tenant-scoped service requires a current internal subscription, approved cancellation terms, explicit test-mode approval, durable operation reservation, and matching provider confirmation before applying the internal scheduled or effective state.
- **Plan changes:** preview is read-only and reports feature/quota differences. Execution is blocked until a supported provider update flow, persistence model, commercial decisions, and approval are complete. No quota excess is deleted.
- **Invoicing and tax:** no invoice issuance or tax calculation is added. Tax/invoice ownership and policy remain unresolved.
- **Background processing:** the existing durable webhook inbox, leases, worker and reconciliation infrastructure are reused. No separate retry scheduler or charge-creation worker is introduced.

## API surface

Lifecycle routes are protected by the existing billing-management authorization (`PROCUREMENT_ADMIN`) and derive organization identity from authenticated context. Cancellation is an action endpoint; cancellation and plan-change previews are read-only. Plan-change execution returns a blocker while execution remains disabled. No browser-supplied amount, provider plan identifier, or tenant identifier becomes authoritative.

## Persistence

The only Phase 4A schema addition is nullable `targetProviderObjectId` on `BillingProviderOperation` plus a partial lookup index. This distinguishes a cancellation target subscription from a provider object created by an operation. The migration is additive and was applied only to a fresh disposable local PostgreSQL cluster for verification. No deployed database was modified. Earlier Procurement destructive migration concerns remain an independent deployment review blocker.

## Operational limits

Do not enable cancellation or entitlement bridge until the relevant commercial approvals are recorded and provider test-mode approval is explicitly configured. Do not enable live mode. Do not migrate legacy organizations into paid subscriptions or change their `Organization.planId`. Do not infer tax or prices from Procurement configuration or quotas.
