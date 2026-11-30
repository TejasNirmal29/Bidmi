# Phase 8 Database Test Closure

## Result: PASS — isolated PostgreSQL and all database tests

Created a fresh PostgreSQL 18.1 cluster under a unique temporary directory and bound it to loopback port 55452. Before migration, `psql` confirmed `bidmi_phase8_billing_test_20261026`, role `phase8test`, server `127.0.0.1`, port 55452 and zero public tables. A second clean database, `bidmi_phase8_billing_final_20261026`, was also identity-verified on that isolated cluster for the final regression run. No pre-existing service, development/staging/production database, Docker container, or customer data was used.

`prisma migrate deploy` applied all 80 checked-in migrations successfully to the empty isolated targets. The final full backend suite reported **178 passed, 0 failed, 0 skipped**, including all eight formerly database-gated cases. Integration fixtures were synthetic and provider interactions were mocked; no Razorpay network call was made.

The first database run exposed a stale expected row order in the reconciliation integration test; its expected values were aligned with the query's `ORDER BY idempotencyKey` before the final clean run.

## Eight database-gated tests

The following eight cases ran successfully with `BILLING_TEST_DATABASE_URL` explicitly set to the final isolated database:

1. `phase2b-database.test.mts` — schema constraints, tenant lifecycle, concurrency and rollback.
2. `phase2b-durable-inbox.test.mts` — provider operation concurrency and ambiguous-write recovery.
3. `phase2b-durable-inbox.test.mts` — inbox deduplication, leasing, retries and quarantine.
4. `phase2b-durable-inbox.test.mts` — payment deduplication and activation approval gate.
5. `phase2b-durable-inbox.test.mts` — reconciliation and ambiguous create quarantine.
6. `phase2c-product-isolation.test.mts` — Core lifecycle does not mutate legacy Procurement records.
7. `phase3a-core-checkout.test.mts` — checkout persistence and approved server pricing.
8. `phase3b-customer-portal.test.mts` — checkout verification and tenant scope.

The test files opt in only with the dedicated environment variable and were run after migrations on the empty final test database. The complete 178-test run included the non-database unit and regression cases as well.

### Repeat-run constraint

These database integration tests currently require a newly migrated empty database per full run. A repeat attempt against the same populated test database exposed fixture cleanup/repeatability issues: a fixed `plan_test_phase2b` Razorpay plan ID collided with the prior run, and reconciliation scanned ambiguous operations left by earlier runs (actual scan count 5 versus the test's expected 3). The final reported run used a second clean database and passed. Harden fixture uniqueness and reconciliation-test isolation before using a persistent shared test database.

## Migration review and loss/recovery evidence

The Phase 3A rehearsal recorded in `PHASE3A_MIGRATION_REVIEW.md` identifies `20261019130000_bidmi_owned_procurement` as destructive: it normalizes request statuses and drops Procurement webhook/outbox tables plus synchronization/callback fields. Prior populated disposable rehearsal evidence found pending replay/correlation state loss; restoring the pre-migration dump recovered its fixture. Phase 8 applied the existing migration only to empty disposable databases, so this run adds no populated-data-loss or restoration proof. Deployment ledger remains unknown. Do not rewrite an already-deployed migration or apply it to a shared environment. Before deployment, establish target migration history and dependent objects; approve retention; and rehearse a reviewed forward-only compatibility path plus backup restore.

## Safe continuation

For repeat runs, create a new isolated empty database or clean test fixture state, verify `current_database()`, server address/port, cluster data path and test-only DB name, then use a process-scoped `BILLING_TEST_DATABASE_URL`. Never seed from development or customer data. The temporary cluster used for this run was stopped after tests.
