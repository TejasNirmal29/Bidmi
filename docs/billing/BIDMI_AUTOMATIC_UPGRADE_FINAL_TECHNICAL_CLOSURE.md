# BID MI Automatic Upgrade — Final Technical Closure

**Date:** 26 November 2026 (Asia/Kolkata)  
**Repository:** `J:\Iravya\Bidmi`  
**Auditor:** Codex independent verification and correction  
**Release verdict:** **NO-GO** for an executable replacement upgrade, external Test Mode experiment, paid upgrade, or production deployment.

## 1. Executive summary

Independent source inspection and fresh-database tests do not substantiate the remediation document's claim that a locally complete synthetic replacement workflow exists. There is no authenticated execution route or Buyer execution UI. More fundamentally, the upgrade quote migration enforces that every quote has `authoritative = FALSE`, `chargeable = FALSE`, and `status = 'DEMONSTRATION'`. The quote table therefore cannot represent the executable quote the coordinator claims to require.

The coordinator is not composed into the application. It treats the collection strategy as verified, permits a missing payment verifier, never calls its atomic finalizer, and follows provider mutations with separate credit, entitlement, and invoice-intent calls. The reconciliation worker is neither wired to app lifecycle nor capable of resolving the full operation. The invoice adapter only writes an audit event; it does not issue or process invoices.

Codex corrected a dangerous false-positive path: persisted execution now rejects non-authoritative/non-chargeable quotes and cross-interval changes, collection selection fails closed when no provider capability is attested, and a positive-payable path cannot proceed without a verifier. The old coordinator “end-to-end success” integration test was replaced with a fresh-Postgres assertion that a demonstration quote causes **zero provider calls, zero execution operations, and zero credit reservations**. These corrections intentionally make the unsupported execution path unavailable. They do not produce the locally executable full replacement workflow requested.

No external provider calls, Razorpay writes, real collections, production database changes, deployments, or legal invoice issuance were performed. The checkout's existing unrelated work was preserved.

## 2. Revision and working tree

- Branch: `feat/checkpoint-e-payment-lifecycle-e2e-verification`
- HEAD: `85a2f61777866f3c91c6878741ff83cc9c442c83`
- The working tree was already heavily modified before this task. It remains modified; no reset, checkout, or broad cleanup was performed.
- The final `git status --short` contained 273 changed/untracked entries. This includes pre-existing unrelated application, billing, procurement, generated, documentation, and test work. Only three upgrade coordinator/test files were edited in this task; the requested closure document is new.

## 3. Independent verification of the 11 remediation findings

| # | Finding | Independent result |
|---|---|---|
| 1 | No complete execution workflow | **Open.** `executeFromPersistedQuote` exists, but no authenticated route invokes it, no app composition constructs it, and the Buyer page only offers demonstration quote/acknowledgment. Current DB constraints prohibit chargeable quotes. |
| 2 | Caller-authored financial inputs | **Partially corrected, not closed.** The coordinator loads quote and catalog data by tenant and checks fingerprint/expiry. This task added rejection of demonstration/nonchargeable quotes and cross-interval changes. There is still no authenticated route binding the actor to a persisted immutable execution consent; `actorUserId` is merely coordinator input. |
| 3 | Replacement payment not verified | **Open.** Verifier injection is optional. Positive payable is now rejected if no verifier is present, but the code only checks after replacement creation/authorization and still supplies an empty order ID. No concrete production or synthetic capture adapter is composed. |
| 4 | Finalization neither atomic nor recoverable | **Open.** `PostgresUpgradeFinancialFinalizationService.finalizeAtomically()` exists, but the coordinator does not call it. The successful path uses separate credit consumption, entitlement update, invoice intent, and operation transition. The standalone rollback test does not prove coordinator finalization. |
| 5 | Invoice intent only | **Open.** `PostgresUpgradeInvoiceAdapter` stores JSON in `billing_upgrade_audit_events`; there is no durable invoice queue/worker, retry lifecycle, invoice-ledger link, or recovery processor for upgrade invoices. Legal issuance remains disabled. |
| 6 | Reconciliation worker unwired/incomplete | **Open.** No `UpgradeReconciliationWorker` construction is present in `app.mts`; startup/shutdown do not call its `start()`/`stop()`. `runOnce()` reads a subscription and leaves the operation `RECONCILIATION_REQUIRED`; it does not finish payment, cancellation, finalization, invoice, or entitlement recovery. |
| 7 | Provider journal misses collection execution | **Open.** A strategy selector is not collection execution. The coordinator previously hardcoded provider proration as verified. Codex removed that unsafe assertion; with no provider capability evidence, positive payable fails closed. No differential or add-on mutation is implemented in this coordinator. |
| 8 | Credit reservation attribution | **Partially corrected.** The PostgreSQL adapter locks a tenant-scoped quote and its attribution, derives a credit amount from quote/attribution, and uses a single-use reservation index. It does not bind the reservation amount to the precise credit consumed by the destination calculation; `min(sourceUnusedValue, eligibleAmount)` may exceed the payable difference. |
| 9 | Entitlement/subscription/operation consistency | **Open.** One adapter updates `planPriceId`; another transaction exists in the finalizer, but neither is orchestrated by the coordinator. Replacement reference, billing dates, remaining cycles, subscription history, consumed credit, invoice intent, operation completion, and entitlement are not proven atomic together. |
| 10 | Source payment method is card-only | **Open.** The resolver and attribution path do not establish strategy-specific UPI AutoPay/eMandate eligibility. No complete provider-method eligibility adapter is composed into an executable workflow. This audit did not perform external Razorpay discovery. Unknown capabilities must remain ineligible. |
| 11 | Coordinator concurrency/restart proof | **Open.** Journal lease primitives have PostgreSQL tests, but the coordinator lacks full separate-process crash/restart evidence across payment, cancellation, finalization, entitlement, and invoice phases. Existing worker test is not recovery completion proof. |

Severity and primary source references (lines are in this checkout):

- **Critical, Finding 1:** `backend/src/modules/billing/api/routes.mts:15-20` contains only the demo quote/consent/status routes; `backend/src/app.mts:275-277` starts other billing workers but not the upgrade worker. The coordinator begins at `backend/src/modules/billing/services/replacement-upgrade-coordinator.service.mts:65`.
- **Critical, Findings 2-4:** coordinator persisted quote entry and validation are at `replacement-upgrade-coordinator.service.mts:91-170`; provider strategy and dispatch at `:218-279`; payment verification at `:320-351`; separate credit/entitlement/invoice actions at `:382-411`. `this.finalizationService` is constructed at `:80` but never used.
- **High, Findings 5-6:** audit-intent-only adapter is `backend/src/modules/billing/repositories/upgrade-financial-execution.repository.mts:279-334`; standalone finalizer is `:336-440`; worker scan/lease/fetch behavior is `backend/src/modules/billing/services/upgrade-reconciliation.worker.mts:18-93`.
- **High, Findings 7-9:** provider step union is `backend/src/modules/billing/services/upgrade-execution-journal.repository.mts:25-30`; credit adapter is `backend/src/modules/billing/repositories/upgrade-financial-execution.repository.mts:44-184`; planPriceId-only entitlement adapter is `:190-267`.
- **Medium, Finding 10:** source-method evidence logic is `backend/src/modules/billing/services/source-payment-evidence-resolver.mts` (method/capability guards in the resolver); payment proof verifier is `backend/src/modules/billing/services/replacement-payment-evidence-verifier.mts:1-68`.
- **Medium, Finding 11:** lease and dispatch primitives are `backend/src/modules/billing/services/upgrade-execution-journal.repository.mts:86-260`; the incomplete worker is referenced above and is not composed in `app.mts`.
- **Schema/UI gate:** `backend/prisma/migrations/20261123150000_billing_upgrade_quote_credit_ledger/migration.sql:39-41`; Buyer execution flag `frontend/src/views/Buyer/Billing/components/AutomaticUpgradeReview.jsx:9,58`.

## 4. Corrections made

In `backend/src/modules/billing/services/replacement-upgrade-coordinator.service.mts`:

- Persisted quote loading now retrieves source/destination price IDs, intervals, status, and authority/chargeability flags.
- Quote execution rejects unless the row is `READY`, authoritative, and chargeable. The existing migration makes those conditions impossible today; this is intentionally fail-closed.
- Cross-interval quote execution is rejected.
- Collection selection no longer asserts provider-managed proration without evidence. No verified strategy means no execution.
- A positive-payable path cannot proceed when no captured-payment verifier was supplied.

In the coordinator integration tests:

- The former “end-to-end” test now verifies a demonstration quote is rejected on fresh PostgreSQL before provider dispatch, operation persistence, or credit reservation.
- The adversarial closure test seeds its own synthetic plan catalog rather than relying on developer database state, and asserts the current non-chargeable quote is rejected. Existing standalone rollback and invoice-intent replay assertions remain separate primitive tests, not end-to-end workflow evidence.

## 5. Runtime composition and Buyer/API state

- `backend/src/app.mts` starts other billing workers but does not construct or lifecycle-manage `UpgradeReconciliationWorker` or `ReplacementUpgradeCoordinatorService`.
- Billing routes expose authenticated demo availability, quote, acknowledgment, and read-only status endpoints. There is no replacement execution route.
- `AutomaticUpgradeReview.jsx` has an immutable compile-time execution-off flag; the visible connected path is explicitly demonstration-only. No payment action is available.
- No desktop or mobile authenticated replacement-workflow acceptance test exists. The automatic-upgrade demo browser test cannot substantiate replacement authorization, payment, reconciliation, completion, or updated history.
- The currently representable quotes are rejected by the new coordinator guard; no path from Buyer consent to synthetic replacement completion is wired.

## 6. Financial execution and evidence

- Integer-paise calculator and strategy selector tests do not make the coordinator's collection path safe. There is no collection method in `ReplacementProviderPort`; creating a provider subscription can have provider-defined collection consequences.
- Source payment capture provenance is fail-closed when capture time is missing, but the complete checks for amount attribution, refunds, discounts, disputes, stale evidence, reservation changes, and concurrent financial state are not composed into a single execution transaction.
- Replacement capture verification is optional by constructor and lacks a concrete runtime lookup. Authorization is not equivalent to captured payment.
- The coordinator does not call its atomic finalizer. Its plan change can occur through an adapter independently of credit consumption, invoice intent, or operation completion.
- No commercial proration, cycle preservation, refund/credit, GST or invoice policy is inferred or approved in this report.

## 7. Database and migration evidence

- Fresh disposable PostgreSQL migration deploy: **116/116 migrations applied**, observed during the full isolated backend suite and each focused integration run.
- Populated migration rehearsal: `node test/run-upgrade-ledger-populated-rehearsal.mjs` — **exit 0**. A fresh disposable cluster was identity-checked; synthetic subscription/payment/invoice rows existed before the new ledger migration; the forward migration preserved those rows and the historical invoice SHA-256 `0ea61e79655167dd3d4aca317c8a78bf44ca6a41858a2dc99762794d68542d7f`; new ledger tables remained empty.
- The quote migration contains `billing_upgrade_quotes_demo_only_check`, enforcing `authoritative=FALSE`, `chargeable=FALSE`, and `status='DEMONSTRATION'`. No schema change was made to bypass it.
- Fresh migration deploy and Prisma validation succeeded. The populated rehearsal verifies preservation for its synthetic fixture; it is not a production database rehearsal.
- No production/shared database was accessed or migrated.

## 8. Invoice and entitlement

- Invoice adapter replay returns the same ID in the focused adversarial test, but its record is an audit intent, not a processed invoice. `processingState` and retry metadata live inside JSON and are not driven by a worker.
- The atomic finalizer inserts a history audit event and invoice intent and updates `planPriceId` plus provider subscription reference in its own transaction. It is not invoked by the coordinator; it does not update billing period/renewal/cycle fields or link to a legal invoice ledger.
- Entitlement activation through that plan change is not atomic with the coordinator's credit consumption and invoice handling.
- Actual legal invoice issuance remains disabled pending Finance/Tax approval.

## 9. Reconciliation and crash recovery

- Worker source has `start()`/`stop()` timer methods, but no application lifecycle wiring. Timer exceptions are swallowed.
- `runOnce()` acquires leases and performs a read-only subscription fetch; active/cancelled results are written back as `RECONCILIATION_REQUIRED`. It does not resolve the operation. Ambiguous provider intents are not blindly redispatched, but recovery across each requested crash boundary is not implemented or verified.
- No separate-process replacement-coordinator restart test or stale-coordinator lease rejection through full workflow was run.

## 10. Exact verification results

| Command | Result | Exit |
|---|---:|---:|
| `node test/run-fresh-isolated-tests.mjs --file src/modules/billing/integration/replacement-upgrade-coordinator.integration.test.mts` | 1 passed, 0 failed, 0 skipped; 116 migrations applied | 0 |
| `node test/run-fresh-isolated-tests.mjs --file src/modules/billing/integration/upgrade-adversarial-closure.integration.test.mts` | 1 passed, 0 failed, 0 skipped; 116 migrations applied | 0 |
| `npm test` | 525 passed, 0 failed, 0 skipped; 4 suites; fresh disposable PostgreSQL | 0 |
| `npm run typecheck` (backend) | Passed | 0 |
| `npm run build` (backend) | Passed | 0 |
| `npm run lint` (frontend) | Passed | 0 |
| `npm run build` (frontend) | Passed | 0 |
| `npx prisma validate` | Schema valid | 0 |
| `node test/run-upgrade-ledger-populated-rehearsal.mjs` | Historical synthetic subscription/payment/invoice preserved; invoice hash unchanged | 0 |

The focused integration test initially failed because the old test expected an execution against a quote that the migration expressly makes non-chargeable. That was a genuine false-positive test expectation and the test was corrected to assert pre-mutation rejection. The adversarial test initially failed because it assumed catalog seed rows; its fixture now self-seeds. Both focused runs passed after those corrections. No tests were skipped in the full backend run.

Not run: authenticated desktop/mobile replacement browser tests, production-bundle execution-gate browser check, PostgreSQL concurrent coordinator workers, process crash/restart through the replacement workflow, or a real provider acceptance test. Required routes and lifecycle implementation are absent, so these would not be meaningful acceptance evidence. No claim is made of Razorpay acceptance.

## 11. Razorpay Test Mode experiment scope

No external Test Mode writes were performed and no experiment was authorized or executed. The existing [`BIDMI_AUTOMATIC_UPGRADE_DIRECT_TEST_MODE_APPROVAL.md`](</J:/Iravya/Bidmi/BIDMI_AUTOMATIC_UPGRADE_DIRECT_TEST_MODE_APPROVAL.md>) documents earlier read-only discovery of six existing plan IDs (6/6 GETs HTTP 200): Basic Monthly `plan_Tvc4oiPXLmRGAv` ₹11,800, Business Monthly `plan_Tvc97TN170jln4` ₹23,600, Basic Annual `plan_Tvc75n4yVR7qjF` ₹1,41,600, Business Annual `plan_TvcBEI2cTJOFAs` ₹2,83,200, Enterprise Monthly `plan_TvcE02k1frJswL` ₹35,400, and Enterprise Annual `plan_TvcGQZNV9Ss9Nc` ₹4,24,800. This is documentary evidence from the prior guarded diagnostic, not a fresh provider query in this audit. The account string `acc_Tp05sgGeg7h56k` remains **configured, not independently tied to the successful key**. Do not call the account endpoint again; the prior inspection records it unavailable.

That older package scopes an in-place `PATCH`, not the replacement workflow now under audit, so it does not authorize replacement creation, mandate authorization, differential collection, cancellation, or cleanup. For a future replacement experiment using the existing monthly plans (no plan creation), the minimum proposed provider-write scope is: **1 synthetic customer create; 1 source subscription create; 1 source authorization; 1 initial source-cycle payment; 1 replacement subscription create; 1 replacement authorization; 1 source cancellation; and 1 replacement cancellation only if separately approved for cleanup.** No separate differential/order is included unless it replaces (never accompanies) the replacement-create collection model and receives a revised approval. This is a requested scope, not a record of execution. Exact API endpoints and any plan mappings must be reconfirmed by the account owner against the selected merchant account before authorization.

For that replacement scope, a conservative requested **maximum simulated debit is ₹3,18,610**: two possible ₹5 authorization validations, one ₹11,800 source cycle, one possible full ₹23,600 destination collection (replacement create), and up to 12 ₹23,600 future Business cycles (₹2,83,200) if provider count behavior schedules them. This avoids adding a differential/add-on to the full destination collection. A separate conservative **maximum simulated refund/credit exposure is ₹3,18,610**, allowing full reversal/credit up to every debit included above; the aggregate gross movement ceiling is therefore **₹6,37,220**. These are ceilings, not predictions or customer amounts. The existing ₹3,18,605/₹11,805/₹3,30,410 figures only cover the older one-auth in-place-update scenario and are not a sufficient replacement-workflow ceiling. If finance/provider evidence indicates other fees, charges, refunds, or cycle behavior, stop and revise the scope upward before any operation.

No Razorpay support ticket is authorized. Any eventual approval must separately name the verified account/key identity, exact operation count and fields, explicit debit/refund caps, cancellation/cleanup permissions, and the generated disposable IDs before the next stage. No action in this report grants that approval.

## 12. Remaining approvals and technical blockers

- **Technical blocker:** the current schema structurally prohibits chargeable quotes; the app has no replacement API/UI composition; there is no verified mutually exclusive collection implementation, complete captured-payment adapter, atomic coordinator finalization, upgrade invoice processor, or resolving reconciliation worker.
- **Business approvals:** Product/commercial cycle strategy, Finance/Tax financial and GST policy, and Legal invoice policy remain unverified. This report does not invent or imply approvals.
- **Provider acceptance:** merchant identity, plan mappings, method-specific mandate/collection behavior, and bounded Test Mode experiment authorization remain unverified. No live provider behavior is claimed.
- Therefore completing the authenticated synthetic replacement workflow safely is not technically unblocked by the current repository alone. Implementing an execution path by changing the quote constraint or assuming a collection policy would weaken an intentional financial guard.

## 13. Release decisions

| Area | Decision | Reason |
|---|---|---|
| Local implementation completeness | **NO-GO** | Replacement workflow is not composed; only demo/preparation exists. |
| Database integrity | **CONDITIONAL GO** | 116 fresh migrations, populated synthetic preservation rehearsal, Prisma validation, and isolated tests pass; no production DB examination and no exhaustive live-database constraint audit. |
| Synthetic financial execution | **NO-GO** | Current quote schema prohibits execution; strategy dispatch, payment evidence, atomic finalization, and recovery are incomplete. |
| Authenticated Buyer workflow | **NO-GO** | No execution API or complete desktop/mobile replacement UI. |
| Legacy billing regression | **GO (local suite only)** | Full fresh-isolated backend suite 525/525 passed; no claim about production runtime/browser regression. |
| Security and concurrency | **CONDITIONAL GO for current disabled gates** | Tenant-scoped constraints and fail-closed checks are present; coordinator-level multi-process/restart and complete execution adversarial proofs remain absent. |
| External Test Mode experiment readiness | **NO-GO** | Collection behavior, plan mappings, merchant evidence, explicit debit/refund ceiling and separate authorization are unresolved. |
| Actual paid automatic upgrades | **NO-GO** | Not executable and no policy/provider acceptance. |
| Production deployment | **NO-GO** | No complete workflow, provider acceptance, operational recovery, or required business approvals. |

