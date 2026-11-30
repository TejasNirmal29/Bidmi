# BID MI — Automatic Upgrade Vertical Slice Acceptance

Date: 2026-11-26 (Asia/Kolkata)

## Executive decision

The local synthetic replacement workflow is implemented and accepted for isolated testing. The authenticated Buyer flow was exercised end to end for all six upward same-interval combinations. Basic Monthly → Business Monthly passed at desktop and mobile viewports. Every browser case checked the resulting operation and financial artifacts in the disposable PostgreSQL database.

This is a deterministic local simulation. It does not perform a Razorpay operation, collect real funds, establish external payment-method eligibility, or issue a legal invoice. Actual paid upgrades and production deployment remain **NO-GO** pending provider acceptance and approved commercial, Finance, Tax, Legal, security and operational controls.

## Repository revision and working tree

- Branch: `feat/checkpoint-e-payment-lifecycle-e2e-verification`
- HEAD: `85a2f61777866f3c91c6878741ff83cc9c442c83`
- The working tree was already broadly modified and contained unrelated work. At final inspection it showed 279 modified or untracked entries. I preserved that state and did not reset, clean, or overwrite unrelated files.
- Relevant implementation: [synthetic-upgrade-vertical-slice.service.mts](/J:/Iravya/Bidmi/backend/src/modules/billing/services/synthetic-upgrade-vertical-slice.service.mts), [synthetic-upgrade-invoice.worker.mts](/J:/Iravya/Bidmi/backend/src/modules/billing/services/synthetic-upgrade-invoice.worker.mts), [migration.sql](/J:/Iravya/Bidmi/backend/prisma/migrations/20261126120000_synthetic_upgrade_vertical_slice/migration.sql), [SyntheticUpgradePanel.jsx](/J:/Iravya/Bidmi/frontend/src/views/Buyer/Billing/components/SyntheticUpgradePanel.jsx), and [synthetic-upgrade-workflow.spec.js](/J:/Iravya/Bidmi/frontend/e2e/synthetic-upgrade-workflow.spec.js).

## Implemented flow and controls

The Buyer route uses authenticated API endpoints for availability, quote preparation, immutable consent, execution, latest-operation recovery and operation status. They are mounted under the billing router with Buyer authentication and the `PROCUREMENT_ADMIN` permission. Execution accepts a persisted quote ID, fingerprint and idempotency key; amounts, source/destination prices and payment references are read from the persisted quote and verified records.

Execution is available only when the explicit synthetic flag is enabled, the runtime is not production/live, provider checkout and normal plan-change execution gates are off, and the database URL and live PostgreSQL identity match the expected disposable loopback database, role, port, system identifier and instance marker. The synthetic service has no provider/network dependency. Unknown or mismatched database identity fails closed. The browser runner additionally blocks external network access.

The UI allows selection among approved, effective, same-interval upward destination prices. The verified workflow matrix was:

| Source | Destination | Interval | Viewport | Result |
|---|---|---|---|---|
| Basic | Business | Monthly | Desktop | PASS |
| Basic | Business | Monthly | Mobile | PASS |
| Basic | Enterprise | Monthly | Desktop | PASS |
| Business | Enterprise | Monthly | Desktop | PASS |
| Basic | Business | Annual | Desktop | PASS |
| Basic | Enterprise | Annual | Desktop | PASS |
| Business | Enterprise | Annual | Desktop | PASS |

Cross-interval changes, equal-tier changes and downgrades are rejected by the transition policy. The UI/API availability query requires an approved, effective matching price, active paid source subscription, and exact captured synthetic source payment evidence.

Each browser workflow verified the quote destination, consent requirement, completed operation, current plan/interval, active paid access, and one persisted operation, collection step, consumed credit reservation, synthetic payment, invoice ledger entry and history record. It also checked the replacement subscription reference, version increment and preservation of the source period/renewal date. No Razorpay domain request was observed.

The financial behavior is deliberately synthetic: captured source value is prorated against the remaining provider-confirmed period; one synthetic differential collection is recorded when payable is positive; source credit is reserved/consumed once; and subscription/organization promotion, history, operation and invoice intent are transactionally written. Monthly remaining cycles are represented as 12 and annual as 1 in this test policy. Tax is displayed as unresolved. This does not approve commercial cycle treatment or a tax calculation for real charges.

## Durable invoice and recovery behavior

The new migration adds durable quote, consent, operation, credit reservation, provider-step journal, synthetic payment, invoice outbox and synthetic invoice ledger records. Quote, consent, payment and invoice evidence, and synthetic subscription history are protected by database immutability triggers. Stable operation/invoice identifiers and uniqueness constraints prevent duplicate synthetic collection and invoice ledger artifacts.

The invoice worker is created only behind the strict synthetic execution configuration, starts and stops with application lifecycle, claims outbox jobs with row locks, and retries failures with backoff. Invoice processing creates only a synthetic ledger record. It does not call the legal invoice issuer. A database-injected invoice failure test verified that the already committed operation remained `SOURCE_CANCELLED`, the outbox became `FAILED`, and replay completed invoice processing without repeating mutation or collection steps.

The complete production Razorpay replacement coordinator and its external mutation reconciliation are outside this synthetic path. The general `UpgradeReconciliationWorker` was not established as a production provider reconciliation runtime by this work. Ambiguous real provider mutations must not be inferred as recoverable from these synthetic tests.

## Adversarial and database evidence

The focused PostgreSQL integration test used the actual billing router and authentication/Buyer/permission middleware. It verified a second real Buyer tenant receives 404 for another tenant’s operation; persisted quote idempotency cannot be reused for a different destination; refund evidence changing after quote invalidates execution before operation or credit reservation; concurrent/replayed requests produce a single operation and collection; immutable records reject updates/deletes; and invoice failure recovery leaves a single completed ledger result. All writes were confined to guarded disposable PostgreSQL clusters.

Fresh migration verification applied all **117** repository migrations on new disposable clusters, including the new synthetic-upgrade migration. A populated migration rehearsal created historical subscription, captured-payment and paid-invoice fixtures before applying the new migration. It confirmed the new forward migration applied once, preserved the subscription/payment/invoice snapshots, preserved the historical invoice SHA-256 (`275b6a3f3b15d49534322a85786a428cf555611e5f801706bd22821d5bf9307e` on the final rehearsal), left new upgrade tables empty and issued no financial artifacts. The rehearsal exited 0.

## Verification commands and results

| Command | Result |
|---|---|
| `npm run test:isolated:fresh -- --file src/modules/billing/integration/synthetic-upgrade-vertical-slice.integration.test.mts` (from `backend`) | 1 passed, 0 failed, 0 skipped; fresh disposable PostgreSQL; exit 0 |
| `$env:BIDMI_PHASE31_ONLY_GROUP='synthetic-upgrade-workflow'; node test/run-phase31-authenticated-browser.mjs` (from `backend`) | 7 passed, 0 failed, 0 skipped; desktop and mobile; fresh 117-migration cluster; exit 0 |
| `npm test` (from `backend`) | 526 passed, 0 failed, 0 skipped; fresh disposable PostgreSQL; exit 0 |
| `npm run typecheck` (from `backend`) | pass; exit 0 |
| `npm run build` (from `backend`) | pass; exit 0 |
| `npx prisma validate` (from `backend`) | schema valid; exit 0 |
| `npm run build` (from `frontend`) | 4,064 modules transformed; production build pass; exit 0 |
| `npm run lint` (from `frontend`) | pass; exit 0 |
| `npx eslint e2e/synthetic-upgrade-workflow.spec.js` plus targeted lint of the panel, billing view and billing API client | pass; exit 0 |
| `node test/run-upgrade-ledger-populated-rehearsal.mjs` (from `backend`) | all populated-data preservation assertions pass; 117th migration rehearsal exit 0 |
| `node --check backend/test/run-phase31-authenticated-browser.mjs` and `git diff --check` on changed implementation/test files | pass; exit 0 |

The production frontend bundle was built. This task did not run the browser flow against a production preview bundle; the complete authenticated replacement acceptance used the isolated test Vite runtime. The initial browser attempts with brittle custom-select assertions and the harness’s unrelated follow-on billing tests failed; those failures exposed test-harness issues, were corrected, and the final focused seven-case run passed. They are not counted as final accepted runs.

The scoped `git diff --check` for implementation and test files passed. A later repository-wide `git diff --check` reported trailing whitespace in generated Prisma output and other already-modified files in the broad working tree; these generated/pre-existing edits were preserved rather than normalized as part of this focused task.

The initial external Razorpay Test Mode authorization package was not executed or updated as part of this local vertical slice. No Razorpay API call, external write, real collection, support ticket, live invoice, production configuration change, or deployment was performed.

## Remaining approvals and release verdicts

Finance/Tax/Legal must approve real upgrade calculation, GST and invoice treatment. Product must approve cycle/anniversary policy. Razorpay merchant identity, eligible payment-method behavior and provider-specific replacement/authorization/collection/cancellation semantics require separate verified acceptance and narrowly scoped authorization. Security/operations must separately approve production gates, reconciliation, monitoring and recovery. None of these approvals is implied by the synthetic fixture or test results.

| Decision area | Verdict | Basis |
|---|---|---|
| Local synthetic implementation completeness | **GO** | Complete authenticated local workflow and all six combinations exercised |
| Database integrity | **GO** | Fresh migrations and populated preservation rehearsal passed; no historical records changed |
| Synthetic financial execution | **GO** | Isolated synthetic differential, credit, state transitions and ledger processing passed persisted-state assertions |
| Authenticated Buyer workflow | **GO** | Seven desktop/mobile browser cases passed against actual app/API and PostgreSQL |
| Legacy billing regression | **GO** | Full backend regression passed 526/526; frontend build and lint passed |
| Security and concurrency | **GO** | Tenant isolation, tampering/idempotency, stale evidence, concurrency, immutable records and retry checks passed in isolated tests |
| External Test Mode experiment readiness | **NO-GO** | No current Razorpay write authorization or externally verified experiment package was used for this work |
| Actual paid automatic upgrades | **NO-GO** | Provider behavior and commercial/financial policy remain unapproved and unverified |
| Production deployment | **NO-GO** | Real execution gates remain disabled; external and business approvals, production reconciliation and operational acceptance remain outstanding |
