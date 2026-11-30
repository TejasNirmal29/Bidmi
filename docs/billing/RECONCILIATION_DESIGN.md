# Reconciliation Design

## Current implementation boundary

The provider adapter can retrieve subscriptions, subscription transactions, and payments. `status-mapping.mts` provides explicit, pure mappings. No scheduled job or database reconciliation runner has been enabled. Reconciliation persistence is blocked until the Phase 1 migration is verified against a disposable PostgreSQL database.

## Required production flow

1. Claim a bounded batch of pending/ambiguous provider operations using a lease or row lock.
2. Fetch authoritative provider state using the stored provider ID. Never create another provider subscription simply because a prior create call timed out.
3. Compare tenant-scoped internal state and version. For missing provider IDs, query provider state using a durable operation reference only where the official API offers a reliable lookup; otherwise leave unresolved for operator review.
4. Persist provider snapshot, reconciliation outcome, audit entry, and supported subscription transition in one DB transaction. Use the existing state machine/CAS and append history atomically.
5. Record unresolved mismatches and retry bounded transient API/database failures with backoff. Do not retry non-idempotent provider writes.
6. Do not change `Organization.planId`, entitlements, procurement add-on records, or invoices.

`ReconciliationRun` and a durable provider-operation record must be used. The latter may require an additive schema migration; none is created in this turn because the isolated database gate failed. No live or recurring reconciliation schedule is configured.

## Operational approval gates

Approved commercial policy/prices, test-account isolation, webhook inbox persistence, migration verification, alert ownership, and operator procedures are required before enabling test-mode orchestration. Separate authorization is required before any live mode configuration.
