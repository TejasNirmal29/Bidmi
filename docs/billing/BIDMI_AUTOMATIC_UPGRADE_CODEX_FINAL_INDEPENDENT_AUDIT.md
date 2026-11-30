# BID MI Automatic Upgrade — Final Independent Audit

**Audit date:** 26 November 2026 (Asia/Kolkata)  
**Repository:** `J:\Iravya\Bidmi`  
**Auditor:** Codex independent review  
**Overall release verdict:** **NO-GO for paid automatic upgrades and production deployment**

## 1. Executive audit summary

The checkout contains useful fail-closed quote, evidence, ledger, journaling, and replacement-coordinator building blocks. They do **not** constitute a working automatic subscription upgrade system. The Buyer API provides demonstration quote and acknowledgment endpoints only. There is no production composition of the execution services, no execution API, no scheduled upgrade reconciliation worker, and no invoice issuance pipeline for upgrade documents.

The 15-step lifecycle stated in the Antigravity handover is not implemented. The replacement coordinator dispatches only replacement creation, mandate verification, and old-subscription cancellation; its “financial finalization” is a credit status update followed by separate entitlement and invoice-intent calls. It does not validate authoritative source payment/quote/consent, verify replacement payment capture, perform a differential collection, atomically finalize local records, or reliably resume each finalization phase after a crash.

The reported 524-test pass is **independently confirmed after one test-fixture correction**: the fresh isolated full backend suite passed **524/524, 0 failures, 0 skips**. The source-payment suite passed 5/5 and the PostgreSQL journal/evidence and coordinator integrations passed 1/1 each. No Razorpay writes or live calls were made.

| Decision area | Verdict | Basis |
|---|---|---|
| Local implementation completeness | **NO-GO** | Connected demo/preparation only; actual execution path is unwired and incomplete. |
| Database integrity | **CONDITIONAL GO** | 116 migrations apply to fresh PostgreSQL; focused journal/coordinator persistence tests and a populated synthetic upgrade-ledger migration rehearsal pass. Production data was not accessed; exhaustive constraint/FK validation not established. |
| Financial execution with isolated synthetic providers | **NO-GO** | Coordinator omits verified charge evidence and differential collection; finalization is not atomic or restart-complete. |
| Buyer authenticated replacement workflow | **NO-GO** | Browser test is demonstration-only; no replacement authorization/payment/reconciliation/completion UI/API is connected. |
| Legacy billing regression | **CONDITIONAL GO** | Full backend regression passes 524/524; authenticated browser regression and operational release checks remain separate. |
| Security and concurrency | **NO-GO** | Journal primitives exist, but execution path lacks authoritative input validation and durable, fenced finalization; adversarial concurrency/restart coverage is incomplete. |
| Controlled external Test Mode experiment readiness | **NO-GO** | Authorization scope was understated; merchant/account and approved experiment prerequisites remain unverified. A corrected scope is in §15. |
| Actual paid automatic upgrade execution | **NO-GO** | Execution gates are off; provider behavior, financial policy, payment evidence, invoice processing, and workflow are incomplete. |
| Production deployment | **NO-GO** | No completed workflow or operational readiness evidence; no deployment was attempted. |

## 2. Repository revision and working-tree status

- Branch: `feat/checkpoint-e-payment-lifecycle-e2e-verification`
- HEAD: `85a2f61777866f3c91c6878741ff83cc9c442c83` (2026-11-15)
- Initial status: 269 changed/untracked paths, 88 tracked files in diff summary, approximately 6,535 insertions and 889 deletions. The tree includes extensive unrelated billing, procurement, email, generated Prisma, and frontend edits.
- The initial broad working tree was preserved. This audit added this report and corrected synthetic test/rehearsal fixtures in `backend/src/modules/billing/integration/replacement-upgrade-coordinator.integration.test.mts`, `backend/src/modules/billing/integration/upgrade-ledger-postgres.integration.test.mts`, and `backend/test/run-upgrade-ledger-populated-rehearsal.mjs`.
- No production/shared database was connected, changed, or migrated.

## 3. Handover claim verification

| Handover claim | Independent result |
|---|---|
| 524 backend tests, no failures/skips | Independently confirmed after a replay-fixture correction: **524 passed, 0 failed, 0 skipped**. |
| 116 migrations applied | Confirmed on fresh disposable PostgreSQL during focused runs; Prisma reported all 116 applied successfully. |
| PostgreSQL replacement coordinator integration passed | Reproduced after fixing the test’s missing synthetic catalog fixture. Test proves a synthetic happy path and one cancellation-timeout/reconciliation observation only. |
| Authenticated automatic-upgrade demonstration browser test passed | Not treated as replacement-flow proof. The test is explicitly a demo; no replacement execution browser workflow exists in the connected Buyer UI/API. |
| Backend typecheck/build, frontend lint/build, Prisma validation passed | Independently rerun and passed; exact commands in §13. |
| Financial execution gates disabled, no Razorpay writes | Source inspection confirms demonstration API fail-closed guards and service constructors default disabled. No external Razorpay mutation was made. |
| All local coordinator/reconciliation/invoice infrastructure complete | Rejected. Coordinator and worker are not wired into `app.mts`; invoice adapter stores an audit intent rather than issuing an invoice; recovery does not complete finalization. |

## 4. Confirmed findings

### Critical — No complete execution workflow

`backend/src/modules/billing/api/routes.mts` exposes availability and `/demo/quote`, `/demo/consent`, and demo operation status routes. `controller.mts` instantiates `BuyerUpgradeDemonstrationService`, which returns non-authoritative, non-chargeable values and records `PREPARATION_ONLY` intent. It does not invoke `AutomaticUpgradeExecutionService` or `ReplacementUpgradeCoordinatorService`. The frontend component is a demo review embedded in `PlanChangeModal`, not a payment-capable replacement flow.

### Critical — Replacement coordinator accepts caller-authored financial inputs

`replacement-upgrade-coordinator.service.mts` accepts plan codes, quote fingerprint, payable amount, provider IDs, count, and actor as request fields. It does not load and validate an authoritative, unexpired quote; bind consent to the persisted quote snapshot; validate source tenant/subscription/plan/period; or verify source payment evidence. It hardcodes `paymentMethod: "card"` into preparation. The coordinator is not reachable from the authenticated API.

### Critical — Replacement payment is not verified

The coordinator treats `verifyMandateAuthorization().authorized` and its optional `paymentId` as sufficient to proceed. No trusted provider payment/invoice record is queried to prove a captured payment, amount, currency, refund/dispute state, billing period, or operation attribution. It can therefore cancel the source and activate access after authorization even when no verified first collection exists.

### Critical — Finalization is neither atomic nor recoverable end-to-end

After source cancellation, the coordinator sequentially consumes credit, activates entitlement, writes an invoice intent, then marks the operation complete. A crash or exception between these calls leaves split state. There is no durable finalization state machine or retry worker for each phase, and the worker does not reconcile invoice/entitlement/credit state to completion.

### High — Claimed invoice processing is only an intent row

`PostgresUpgradeInvoiceAdapter.issueUpgradeDocument` inserts `UPGRADE_INVOICE_INTENT_RECORDED` into `billing_upgrade_audit_events` and returns a newly generated ID even if the idempotent insert conflicts. It does not create a `BillingInvoice`, enqueue a processing job, issue a legal/tax document, retry, or reconcile. On replay, the returned random ID may differ from the ID persisted in the original event.

### High — Reconciliation worker is unwired and does not reconcile outcomes

`UpgradeReconciliationWorker` has only `runOnce`; `app.mts` contains no construction/start/schedule/shutdown integration. It fetches one subscription and marks the operation `RECONCILIATION_REQUIRED` for either `active` or `cancelled`; it does not distinguish source/replacement state, cancellation outcome, payment evidence, nor resume finalization. Its “reconciled” count is therefore not a completed recovery count.

### High — Durable provider journal covers only three dispatched coordinator operations

The schema allows a `DIFFERENTIAL_PAYMENT` step, but the coordinator never executes it. Replacement authorization is a provider read/authorization check, not a collection intent. Provider events/webhooks are not connected to this upgrade journal. The order of source cancellation, old access preservation, replacement billing start, remaining cycles, and renewal date is not proven.

### High — Credit reservation amount and attribution are not bound to coordinator quote

`PostgresUpgradeCreditReservationAdapter.reserve` selects the latest attribution for a quote and inserts the caller-provided amount. It does not ensure `amountMinor` is bounded by the attribution or that it equals the authoritative quote’s eligible credit. The ledger repository has stronger single-use primitives, but the coordinator uses the separate adapter and does not prove that the selected attribution is authoritative.

### High — Entitlement promotion does not establish subscription/operation consistency

`PostgresUpgradeEntitlementActivationAdapter` selects an approved price by plan code and interval and updates only `organization_subscriptions.planPriceId`. It does not assert the old source price is the expected source, verify operation/provider references or period/cycle values, record operation completion in the same transaction, consume/record credit in that transaction, or write immutable subscription history. It does not preserve/derive replacement renewal dates or remaining cycles.

### Medium — Source-payment evidence is strict card-only and incomplete for refunds/discounts

`SourcePaymentEvidenceResolver` validates a provider payload’s `method === "card"`, exact capture provenance, subscription/plan/period/payment IDs, currency, refund amount, and dispute status. The card-only rule would block source payments made under UPI AutoPay or eMandate even when considering a replacement workflow. Eligibility should be strategy-specific: those methods are not eligible for in-place updates, but may be considered for replacement only with verified source evidence and fresh replacement authorization. The query has no invoice attribution join and reads refunds/disputes from the stored payload; freshness and changes between quote and reservation are not transactionally revalidated. `amount_refunded` is only accepted when less than the original payment, so full-refund cases fail closed, as intended. Discount fields are not independently checked against invoice/payment details.

### Medium — No actual concurrent multi-worker/restart lifecycle proof for this coordinator

The journal integration proves consent/idempotency/lease behavior and source evidence checks in a separate process. The replacement integration does not spawn competing Buyer sessions/workers or crash/restart at each requested boundary. It uses a synthetic provider in the same process; the worker test only checks that it scans at least one row.

## 5. Corrections implemented

- Corrected the replacement coordinator PostgreSQL integration fixture so fresh migration runs create synthetic BASIC/BUSINESS plan and approved monthly price rows instead of relying on a preseeded database. It uses synthetic provider plan IDs and remains within the disposable test cluster.
- Reran the focused integration successfully: **1 passed, 0 failed, 0 skipped**. This is a test-fixture correction, not evidence that the incomplete runtime workflow is release-ready.
- Corrected the quote/credit-ledger process-replay integration to replay whichever idempotency key actually won the concurrent reservation race. It previously always replayed the first key and failed when the other valid key won.
- Corrected the populated-ledger rehearsal filter to apply only migrations preceding its target before seeding historical rows. Later migrations reference tables introduced by the target and cannot be applied to the pre-target database.
- No commercial, tax, financial, provider, or production gate was changed.

## 6. Remaining mocked or unwired interfaces

- `RazorpayUpgradeAdapter` depends on an abstract client and defaults disabled. No production composition or actual capabilities source is supplied for `fetchUpdateCapability`.
- `ReplacementProviderPort` integration tests use inline fakes. No provider implementation for replacement creation, fresh mandate authorization, source cancellation, or read-only reconciliation is wired.
- `UpgradePaymentEvidenceVerifier` has a fail-closed implementation; no upgrade charge verifier is composed into the replacement coordinator.
- `UpgradeReconciliationWorker` is not scheduled or lifecycle-managed.
- `PostgresUpgradeInvoiceAdapter` is an audit-intent writer, not an invoice adapter.
- `AutomaticUpgradeExecutionService` uses an in-place plan-update path, separate from the replacement coordinator; neither is in the runtime composition graph.
- The quote path is demonstration-only (`authoritative=false`, `chargeable=false`), and the frontend does not submit execution consent to a replacement workflow.

## 7. Financial calculation verification

The provisional calculator uses integer paise and BigInt intermediate ratio arithmetic with half-up rounding. Its output is explicitly `authoritative=false`, `chargeable=false`, and uses an unresolved tax treatment by default. It covers refunds, discounts, prior credit, excess credit and inclusive/exclusive 18% demonstration calculations in unit examples.

This is not an approved upgrade pricing policy. `UpgradeFinancialCalculator` does not itself verify that source paid amount, refunds, discounts, previous credit, destination price, GST mode, or period came from authoritative current records. Negative net amount is clamped to zero payable and reported as excess credit; no approved refund/credit-note process exists. Month/year are annotations; actual fraction uses provider period duration in milliseconds. Quote snapshot/fingerprint helps demo idempotency, but execution consent is not connected to an authoritative persisted quote in the runtime.

Independent numerical hand-check for the example: 15 of 30 days remain; ₹11,800 paid gives ₹5,900 unused, destination remainder is ₹11,800, proposed payable is ₹5,900. If that total is GST-inclusive at 18%, the provisional split is ₹5,000 taxable + ₹900 GST. This is arithmetic verification only, not tax approval.

## 8. Database integrity verification

- Fresh disposable PostgreSQL migration deploy reported **116 migrations found; all successfully applied** in the focused runs.
- Full backend regression applied **116/116** migrations on its isolated cluster and passed.
- Populated rehearsal passed on synthetic historical subscription/payment/invoice records. Pre/post rows matched, the invoice hash remained `7c12e066cf41ade003290bc4d64bb0413b1781069f55a9656a3a9cfcf3adc3dc`, and no upgrade records or financial artifacts were created. The first run exposed the rehearsal’s incorrect later-migration filter; the corrected rerun exited 0.
- Upgrade migrations add tenant-scoped FKs, unique organization/idempotency keys, single-use payment attribution, credit reservation constraints, operation scope, lease-pair constraints, and provider-step uniqueness/state checks.
- `replacement-upgrade-coordinator.integration.test.mts`: **1/1 passed** after fixture correction.
- `upgrade-execution-journal-postgres.integration.test.mts`: **1/1 passed**, including separate-process repository replay/lease and capture-provenance cases.
- The populated migration rehearsal covered only synthetic disposable records; production/historical business rows were not accessed. Complete FK/check validation and a database rollback spanning all finalization tables were not independently run. The quote-ledger suite did exercise concurrent credit reservations on its disposable fixture.

## 9. Replacement coordinator verification

The focused integration uses inline synthetic provider responses and proves a persisted preparation, reservation consumption, plan-price update, invoice-intent audit row, and cancellation timeout is surfaced as `RECONCILIATION_REQUIRED`. It does not validate actual subscription/catalog records against quote fields; the fixture contains only demonstration quotes. The success fake’s “payment ID” is invented and is not backed by captured payment evidence. No differential collection, duplicate-provider-event, timeout-at-create, lost cancel response, multiple active attempt, renewal race, or entitlement/invoice crash recovery is covered by this test.

## 10. Reconciliation and crash recovery

The journal provides lease tokens, fencing generation, immutable consent snapshots, unique step/idempotency keys, ambiguous status, and read-only repository restart evidence. The worker’s scan/fetch is not scheduled and its result does not resolve the operation; no distinct process restart of the worker is tested. Crash points requested in the audit (before intent, after dispatch, during cancellation, financial finalization, entitlement, invoice) have not been demonstrated for this coordinator. Ambiguous provider mutation is not blindly retried by `runStep`, but there is no implemented decision path to recover and finish it.

## 11. Invoice and entitlement verification

The upgrade invoice adapter writes a uniquely keyed audit intent only. It creates no invoice ledger row, document, invoice outbox item, retry, or reconciliation state; therefore the “invoiceId” it returns is not an issued invoice identifier. Entitlement activation only promotes `planPriceId`. There is no operation-scoped atomic transaction spanning source/replacement provider references, billing dates, cycles, credit consumption, invoice status, entitlement, and `COMPLETED` state. Actual invoice issuance correctly remains disabled pending Finance/Tax/Legal policy, but durable intent processing infrastructure is also absent.

## 12. Authenticated frontend and API verification

The routes are Buyer-permission protected and use organization-bound demo services; the demo test can establish demonstration-only quote and acknowledgment behavior. The current UI does not provide replacement subscription authorization, payment processing, pending/reconciliation states, failure recovery, final completion, updated billing history, or actual renewal/cycle details. Direct HTTP execution routes do not exist. Cross-tenant/role checks in demo paths do not prove execution consent replay/tampering defenses because no execution endpoint exists. Desktop/mobile end-to-end replacement workflow and production-bundle replacement tests were not run because that workflow is not implemented.

## 13. Exact test results

| Command | Result | Exit |
|---|---|---:|
| `node test/run-fresh-isolated-tests.mjs --file src/modules/billing/integration/replacement-upgrade-coordinator.integration.test.mts` (before fixture fix) | **0 passed, 1 failed, 0 skipped**; fresh DB had no BASIC/BUSINESS plan rows | 1 |
| Same focused coordinator command (after fixture fix) | **1 passed, 0 failed, 0 skipped** | 0 |
| `node test/run-fresh-isolated-tests.mjs --file src/modules/billing/services/source-payment-evidence-resolver.test.mts` | **5 passed, 0 failed, 0 skipped** | 0 |
| `node test/run-fresh-isolated-tests.mjs --file src/modules/billing/integration/upgrade-execution-journal-postgres.integration.test.mts` | **1 passed, 0 failed, 0 skipped** | 0 |
| `node test/run-fresh-isolated-tests.mjs --file src/modules/billing/integration/upgrade-ledger-postgres.integration.test.mts` (before replay-fixture fix) | **0 passed, 1 failed, 0 skipped**; process probe attempted the losing idempotency key | 1 |
| Same focused ledger command (after replay-fixture fix) | **1 passed, 0 failed, 0 skipped** | 0 |
| First `node test/run-upgrade-ledger-populated-rehearsal.mjs` | Failed before fixture creation; copied later migrations referenced the excluded target table | 1 |
| Same populated rehearsal (after filter fix) | Synthetic populated migration and hash preservation passed | 0 |
| `npm test` | **524 passed, 0 failed, 0 skipped**, fresh disposable PostgreSQL, all migrations applied, network guard active | 0 |
| `npm run typecheck` | Passed, no TypeScript diagnostics | 0 |
| `npm run build` (backend) | Passed; API, email worker, and seed bundles emitted | 0 |
| `npm run lint` (frontend) | Passed | 0 |
| `npm run build` (frontend) | Passed; Vite transformed 4,063 modules | 0 |
| `npx prisma validate --schema prisma/schema.prisma` | Schema valid | 0 |

The initial coordinator failure was a test fixture defect. There was a further fixture attempt failure before the final direct-values fixture passed; these were not product assertions and the passing final run supersedes them. No mock or demonstration test is described as Razorpay acceptance.

## 14. Fresh and populated migration results

- Fresh: **116/116** migrations applied on the final full-suite disposable cluster.
- Populated: synthetic historical tenant/subscription/payment/paid-invoice rehearsal passed across the additive upgrade-ledger migration; row comparison and hash preservation passed.
- Historical production invoices were not accessed; populated rehearsal evidence is synthetic and disposable only.
- Constraint/FK validation: migrations created constraints successfully; a separate exhaustive catalog validation query was **NOT RUN**.

## 15. Corrected Razorpay Test Mode experiment scope

The handover’s “₹200 maximum simulated debit” is not a valid bound for the listed scope. Its own existing Business Monthly plan is ₹23,600, and a replacement authorization may collect an initial amount under provider behavior. An experiment must specify the cap across **all** source authorization/initial collection, replacement authorization/collection, any approved single differential/add-on collection, and cleanup/reversal actions.

**Minimum operation scope, after a separate explicit authorization and with exact verified Test Mode plan IDs:**

1. Read-only discovery of merchant/account identity, current plan mappings, subscription state, enabled recurring methods, and test-mode status. Do not call the unavailable accounts endpoint again with standard merchant keys.
2. Reuse only the already recorded plan IDs if read-only ownership/mapping is reconfirmed: Basic Monthly `plan_Tvc4oiPXLmRGAv` (reported ₹11,800) and Business Monthly `plan_Tvc97TN170jln4` (reported ₹23,600). These IDs and prices are handover claims, **not independently re-verified in this audit**. Do not invent low-value plan IDs.
3. Create one disposable source subscription only if no suitable disposable eligible subscription exists; complete its explicit test authorization and initial source collection.
4. Create one replacement subscription, complete one fresh mandate authorization, and observe whether authorization causes an immediate collection.
5. Select exactly one commercial collection strategy: provider-managed proration **or** a separately approved differential/add-on. Never combine an upfront add-on and a separate differential collection, or a full destination charge plus differential for the same period.
6. Confirm the old subscription’s cancellation timing, verify no overlap/duplicate renewal, then cancel/reconcile the replacement and clean up test objects where supported.

**Exposure worksheet:** aggregate maximum simulated debit must be the arithmetic sum of the maximum possible debit for each authorized source and replacement authorization/collection, plus the one permitted upgrade collection if distinct. With the handover’s existing catalog plans, a conservative bounded experiment could expose up to **₹11,800 source + ₹23,600 replacement = ₹35,400**, *before* any separately approved differential; that is a ceiling only if the provider confirms the stated initial-charge behavior and operation count. Since actual proration/add-on behavior and initial charges are unverified, the authorization request must state those unknowns and set a higher explicitly bounded aggregate cap only after verifying provider behavior. The current evidence is insufficient to state a final safe total cap.

Maximum simulated refund/credit exposure must be listed separately as the sum of any source cancellation refund, prorated provider refund, and explicitly approved test reversal/credit action. It is **not ₹0** merely because real funds are absent in Test Mode. No refund amount or behavior was verified; the authorization request must cap it explicitly or forbid refunds and require manual reconciliation if a provider refund appears.

Merchant verification previously recorded for `acc_Tp05sgGeg7h56k` is stale unless the account/key fingerprint is unchanged and the accepted verification artifact is still valid. The audit did not repeat a failing accounts API request. Do not execute the experiment from this audit; the user explicitly forbids external Test Mode writes without separate explicit authorization.

## 16. Remaining external and financial approvals

- Approved upgrade credit/proration policy, including unused credit and excess credit treatment.
- Finance/Tax approval for inclusive/exclusive pricing, GST basis/rounding, tax invoice issuer/timing, refund and credit-note rules.
- Product approval for replacement commercial strategy, mandate conversion, anniversary, cycle carry-forward, cancellation timing, and renewal overlap behavior.
- Legal/compliance review of mandate authorization and customer consent wording.
- Verified merchant identity/account scope and method/currency/mandate eligibility evidence.
- Separate explicit authorization for any external Test Mode mutation with aggregate debit and refund caps.

No approval was inferred or fabricated. Existing production and financial execution gates remain disabled.

## 17. Final release decision

**NO-GO** for paid automatic upgrades, controlled Test Mode writes, or production deployment. The safe current behavior is demonstration/preparation only. Do not enable execution flags or expose a payment action until authoritative quote/payment evidence, strategy-specific method eligibility, single-collection policy, durable cancellation/finalization/reconciliation, real invoice processing, authenticated Buyer workflow, concurrency/crash tests, migration rehearsal, and required written approvals are complete.

### Evidence links used for payment-method capability review

- Razorpay’s current India subscription update summary distinguishes eligible card updates from domestic-card end-of-cycle offer changes and states UPI AutoPay/eMandate subscriptions do not support in-place updates: [Razorpay subscriptions and billing changes](https://razorpay.com/blog/international-subscriptions-india/).
- Razorpay describes recurring support for cards, UPI and eMandate, but recurring-method support alone does not establish update or account eligibility: [Razorpay Subscriptions](https://razorpay.com/subscriptions/).
- No universal ₹5,000 or ₹200,000 recurring limit was relied upon. Merchant, instrument, mandate, category, currency and transaction-specific conditions require current account-level verification.
