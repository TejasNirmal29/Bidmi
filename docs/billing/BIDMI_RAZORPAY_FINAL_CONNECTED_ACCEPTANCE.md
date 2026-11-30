# BID MI — Final Connected Razorpay Acceptance

**Date:** 2026-11-27  
**Repository:** `J:\Iravya\Bidmi`  
**HEAD:** `85a2f61777866f3c91c6878741ff83cc9c442c83` on `feat/checkpoint-e-payment-lifecycle-e2e-verification`  
**Working tree:** 286 modified/untracked entries at final inspection. The tree contains extensive pre-existing billing, procurement, documentation, generated, and QA work. No reset, clean, commit, push, migration against a shared database, or production configuration change was performed.

## Executive decision

**The requested connected Basic Monthly → Business Monthly Razorpay workflow is not accepted.** The repository has a Razorpay replacement provider and authenticated route scaffolding, but the execution path cannot complete: quote persistence and execution preconditions conflict, paid collection remains hard-disabled, no Order/Checkout callback resumes the coordinator, and the coordinator does not use its atomic finalizer. No complete authenticated Razorpay-adapter desktop or mobile flow exists to run.

I corrected the reconciliation runtime defects and the execute route's validated fingerprint field mismatch, added PostgreSQL regression assertions, and corrected the stale reconciliation description in the earlier acceptance note. The 539-test backend suite and builds pass. Those results establish regression health for this tree, not successful connected Razorpay upgrade execution.

No external Razorpay requests or writes were made. All financial execution gates remain disabled.

## Actual runtime call paths

### Authenticated execution route

`backend/src/modules/billing/api/routes.mts` mounts `POST /subscription/upgrade/razorpay/execute` behind `authenticate`, `requireBuyer`, and `requirePermission("PROCUREMENT_ADMIN")`, with `SyntheticUpgradeExecuteDto` validation. The controller uses the authenticated actor’s organization and user IDs and composes the PostgreSQL credit, entitlement, and invoice adapters with `createRazorpayReplacementUpgradeCoordinator()`.

The controller now passes the validated `quoteFingerprint` value as `expectedQuoteFingerprint`; previously the DTO accepted `quoteFingerprint` while the controller read `expectedQuoteFingerprint`, so a valid request would compare against `undefined`.

The route remains gated by `isRazorpayReplacementUpgradeEnabled()` and returns 404 while disabled. The runtime gate requires its dedicated flag and approval reference, Test Mode, and non-production. This acceptance did not enable the gate.

### Authenticated Buyer reconciliation

`POST /subscription/upgrade/razorpay/operations/:operationId/reconcile` calls `UpgradeReconciliationWorker.reconcileSingleOperation(organizationId, operationId)`. It does **not** call `runOnce(10)`. The operation lookup includes both `id` and authenticated organization ID, and a cross-tenant miss returns before any provider request.

The earlier implementation incorrectly fell back to the local subscription UUID instead of the stored Razorpay subscription ID. The batch path also selected no provider IDs and attempted to update a nonexistent `state` column. Those defects are corrected. Both reconciliation entry points now fetch the stored replacement provider subscription ID, or the stored source provider subscription ID if replacement creation is not confirmed. Results are called `inspected`, because a read-only subscription snapshot alone cannot resolve financial state or finalize an operation. Neither path advances the operation to completion.

The worker’s `start()`/`stop()` methods are not connected to app lifecycle. It is not scheduled in `app.mts`; scheduling a read-only inspector would not complete recovery. The application’s existing billing webhook runtime is not connected to upgrade Order/payment resumption or replacement finalization.

## Confirmed implementation gaps

1. **Execution is internally unreachable.** `executeFromPersistedQuote()` requires a quote with `status='READY'`, `authoritative=true`, and `chargeable=true`. `PostgresUpgradeExecutionJournalRepository.createPreparation()` inserts only when that same quote is `status='DEMONSTRATION'`, `authoritative=false`, and `chargeable=false`. No connected quote/consent path bridges these states. This is a local implementation contradiction, not an external approval blocker.
2. **No differential Checkout lifecycle is connected.** The provider has a standalone `createDifferentialOrder()` and `verifyDifferentialPayment()` implementation, but the coordinator does not invoke them. There is no persisted Order handoff, authenticated Checkout completion route, durable verified-payment resume call, or Buyer UI for the Razorpay replacement flow.
3. **The coordinator rejects payable executions.** `selectMutuallyExclusiveCollectionStrategy()` is invoked with all three capability attestations hard-coded `false`; positive payable values therefore fail closed. The mandate verification method returns `paymentId: null`, correctly preventing an authorization from being mistaken for captured differential funds, but no separate payment continuation exists.
4. **Atomic finalization is unused.** `PostgresUpgradeFinancialFinalizationService.finalizeAtomically()` exists, but the coordinator instead calls credit `consume()`, entitlement `activateUpgrade()`, invoice `issueUpgradeDocument()`, and journal transition in separate operations. A crash can split these effects. The existing invoice adapter writes an audit intent only; no upgrade invoice outbox processor/retry path is connected.
5. **Consent is incomplete for the connected route.** The route requires a quote fingerprint, but there is no connected Razorpay consent record/endpoint consumed by the coordinator. The coordinator synthesizes a consent snapshot from its execution request rather than loading an immutable Buyer acceptance record bound to the exact financial presentation.
6. **Replacement activation and history are incomplete.** A plan price update adapter and audit-history insert exist, but the coordinator is not using the atomic transaction that combines reservation consumption, subscription update, immutable history, invoice intent, and operation completion. Replacement provider subscription IDs and verified payment references are not proven transactionally linked to a completed operation.
7. **No connected browser acceptance path exists.** The Buyer billing page contains the accepted synthetic workflow, but `rg` found no UI caller of the Razorpay replacement routes or differential Checkout handoff. A synthetic provider/browser test cannot substitute for this missing path.
8. **No complete crash recovery path exists.** The upgrade worker inspects one provider subscription, but does not distinguish authorization, payment, cancellation, finalization, or invoice stages; does not reconcile Order payments; and cannot resume the coordinator. The worker is not started or stopped by the application.

These findings prevent completion of the requested connected upgrade using local synthetic provider responses. They are not categorized as Finance/Tax/Product/Legal approval requirements. External approvals are separately required only before real financial policy activation, legal document issuance, external Test Mode writes, or production use.

## Corrections implemented in this verification

- Fixed the Razorpay execute controller to forward the DTO-validated `quoteFingerprint` field into the persisted quote comparison.
- Corrected recovery queries to load stored source/replacement Razorpay subscription IDs, never the local subscription UUID.
- Removed the batch worker’s invalid update of a nonexistent `state` column. It now reports `inspected`, leaving operation status unchanged because a provider GET is not financial finalization evidence.
- Made single-operation reconciliation return `inspected`, validates fetched provider object identity, and remains tenant-scoped.
- Expanded the isolated PostgreSQL integration test to prove a cross-tenant request causes zero provider calls, an own-tenant request fetches the exact Razorpay ID, and batch inspection leaves the operation in `RECONCILIATION_REQUIRED`.
- Added explicit Test Mode gate checks for dedicated approval, production rejection, and live-mode rejection.
- Corrected `BIDMI_RAZORPAY_CONNECTED_WORKFLOW_ACCEPTANCE.md`: its route calls `reconcileSingleOperation`, not `runOnce(10)`, and provider inspection does not finalize the operation.

No migration was needed for these corrections. No existing Buyer synthetic browser workflow files were changed.

## Persisted financial assertions

The fresh PostgreSQL integration test verified only the reconciliation facts above. It did **not** execute a replacement subscription, differential Order, payment capture, cancellation, credit consumption, entitlement change, invoice processing, or billing-history finalization. No persisted records assert a completed connected Razorpay upgrade.

Provider unit tests exercise mocked HTTP/provider snapshots, Checkout HMAC, exact Order/payment amount and currency checks, no payment attribution from mandate authorization, ambiguous creation without retry, and cancellation confirmation. These remain unit-level adapter evidence, not coordinator or browser acceptance.

## Verification results

All persistence tests used a newly created disposable PostgreSQL cluster. The targeted run created an isolated database, applied all 117 migrations, and stopped/removed the test cluster. No populated-database migration rehearsal was needed because no schema migration was added.

| Check | Exact command | Result |
|---|---|---|
| Focused provider/experiment/coordinator tests | `node --import tsx --test src/modules/billing/providers/razorpay/provider.test.mts src/modules/billing/providers/razorpay/razorpay-replacement-upgrade-provider.test.mts src/modules/billing/providers/razorpay/razorpay-lifecycle-experiment.test.mts src/modules/billing/services/replacement-upgrade-coordinator.service.test.mts` (from `backend`) | Exit 0; 24 passed, 0 failed, 0 skipped |
| Connected reconciliation PostgreSQL integration | `node test/run-fresh-isolated-tests.mjs --file src/modules/billing/integration/razorpay-connected-workflow.integration.test.mts` (from `backend`) | Exit 0; 1 passed, 0 failed, 0 skipped; 117 migrations applied |
| Full backend regression | `node test/run-fresh-isolated-tests.mjs` (from `backend`) | Exit 0; 539 passed, 0 failed, 0 skipped; 117 migrations applied; duration 353779.7 ms |
| Backend typecheck | `npm run typecheck` (from `backend`) | Exit 0 |
| Backend build | `npm run build` (from `backend`) | Exit 0 |
| Frontend lint | `npm run lint` (from `frontend`) | Exit 0 |
| Frontend production build | `npm run build` (from `frontend`) | Exit 0; 4064 modules transformed |
| Prisma validation | `npx prisma validate` (from `backend`) | Exit 0 |
| Scoped tracked-file whitespace validation | `git diff --check -- backend/src/modules/billing/api/controller.mts` | Exit 0 |
| Desktop/mobile connected replacement browser workflow | No runnable connected Buyer flow is wired | Not run; missing implementation, not an external approval blocker |
| Production-bundle direct HTTP upgrade gate check | No end-to-end HTTP gate test was run in this pass | Not run; gate function tests and code inspection only |
| Populated migration rehearsal | No schema migration added | Not applicable |

An initial focused PostgreSQL attempt failed because its test fixture assumed seeded Basic/Business rows in a fresh migration-only database. I corrected the integration fixture to create its own disposable plan/price rows; the final targeted run and full suite then passed. This is test fixture preparation only; no commercial catalog or non-disposable records were changed.

The final whole-tree `git diff --check` returned exit 1 because the already-dirty working tree contains trailing whitespace in generated Prisma client files and blank lines at EOF in `backend/src/modules/billing/providers/razorpay/provider.test.mts` and `frontend/e2e/local-billing-lifecycle.spec.js`. Those pre-existing/unrelated lines were preserved rather than normalized as part of this correction.

## Razorpay docs and external experiment boundary

Current official documentation consulted includes [Create a Subscription](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/), [Standard Checkout integration](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/), and [Webhook validation/idempotency](https://razorpay.com/docs/webhooks/validate-test/). Provider Test Mode behavior is not inferred from these local tests.

No external experiment was run. Before any separate experiment, authorization must name the verified merchant account and key identity, approved disposable plan mapping (or authorize two new plan creations), method and authorization behavior, exact operations, monitoring/cleanup owner, and stop conditions. The proposed bounded lifecycle request is:

- At most 2 plan creations: one ₹100 monthly INR source and one ₹200 monthly INR destination.
- At most 2 subscription creations, no retries.
- At most 2 authorization attempts, no retries, each planned at no more than ₹5.
- At most 2 captured collections: expected ₹100 source and up to ₹200 unexpected full destination charge. No separate differential Order or add-on.
- At most 2 cancellation calls, each subscription at most once; ambiguous outcomes are read-only reconciled, never retried.
- **Aggregate simulated debit ceiling: ₹310** (₹100 + ₹200 + ₹5 + ₹5).
- **Separate simulated refund/credit exposure ceiling: ₹310.** Explicit refunds remain out of scope (zero authorized refund operations).

The runner’s process-local counter is not a Razorpay-enforced limit. The previous preparation record says merchant account association was unverified and plan IDs are not the disposable ₹100/₹200 experiment plans. The experiment remains **NO-GO** until separate explicit user authorization and required identity/operational checks. This document does not authorize an external mutation.

## Release verdicts

| Area | Verdict | Evidence |
|---|---|---|
| Connected local implementation | **NO-GO** | Quote/journal preconditions conflict; Checkout and coordinator resume are absent; atomic finalization is unused |
| Financial integrity | **NO-GO** | Exact adapter payment verification is tested, but no end-to-end persisted capture-to-atomic-finalization path exists |
| Buyer workflow | **NO-GO** | No authenticated Razorpay replacement UI/Checkout route completion or desktop/mobile browser acceptance |
| Security and recovery | **CONDITIONAL GO** for tested tenant-scoped read-only inspection and fail-closed gates; **NO-GO** for financial recovery | Cross-tenant provider-call test passes; recovery cannot resume payments/finalization |
| Legacy regression | **GO** for this local regression set | 539/539 backend tests, backend/frontend builds, frontend lint and Prisma validation passed |
| External Test Mode readiness | **NO-GO** | Connected path is incomplete; merchant ownership/exposure controls require separate verification and explicit authorization |
| Paid execution | **NO-GO** | No connected charge/finalization implementation acceptance; gates remain disabled |
| Production deployment | **NO-GO** | Connected Buyer flow, durable recovery, legal invoice policy and external acceptance are not established |

## Files changed by this verification

- `backend/src/modules/billing/api/controller.mts`
- `backend/src/modules/billing/services/upgrade-reconciliation.worker.mts`
- `backend/src/modules/billing/services/upgrade-execution-journal.repository.mts`
- `backend/src/modules/billing/integration/razorpay-connected-workflow.integration.test.mts`
- `backend/src/modules/billing/providers/razorpay/razorpay-replacement-upgrade-provider.test.mts`
- `docs/billing/BIDMI_RAZORPAY_CONNECTED_WORKFLOW_ACCEPTANCE.md`
- `docs/billing/BIDMI_RAZORPAY_FINAL_CONNECTED_ACCEPTANCE.md`

No frontend files, production records, historical financial records, provider configuration, Razorpay account, or non-disposable database were changed.
