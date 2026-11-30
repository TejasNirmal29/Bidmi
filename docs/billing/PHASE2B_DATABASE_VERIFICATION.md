# Phase 2B database verification

## Scope and isolation

Verification used a newly initialized PostgreSQL 18.1 cluster under `backend/.billing-phase2b-pg/data`, bound only to `127.0.0.1:55439`. A dedicated `billing_test_owner` role and `bidmi_billing_test` database were used. No existing BID MI, staging, or production database was used. The cluster and database are disposable and contain only migration/test fixtures.

All 78 repository migrations were applied in order with Prisma Migrate. Prisma reported the database up to date. The focused database suite verified the nine Phase 1 billing tables, tenant-composite foreign keys, unique provider identifiers, the partial one-current-subscription index, check constraints, rollback, optimistic version updates, duplicate concurrent subscription prevention, and tenant-scoped lookup.

The Phase 2B migration adds durable provider operations and webhook lease/retry/quarantine fields. Its operation constraints cover scoped idempotency, provider mode/object identity, request fingerprints, attempts and reconciliation state. Prisma schema validation and isolated client generation were run; generation output was directed to the disposable task directory, not the pre-existing generated client.

## Drift and preservation

The final Prisma migration status was up to date. A schema-to-migration diff still reports differences in unrelated, already-dirty Procurement and user models/indexes (including budget transactions, purchase orders, RFQs, vendors, users and service-offer indexes). These are outside billing scope and were not changed to make the diff clean. No billing-specific drift remained after aligning the existing reconciliation table map and the provider-operation organization foreign-key name.

## Cleanup

The test cluster is temporary and must be stopped and its `backend/.billing-phase2b-pg` directory removed after the verification session. No database cleanup command targets any other path or database.
