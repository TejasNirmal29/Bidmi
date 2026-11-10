# BID MI Complete End-to-End QA Report

**Run date:** 2026-11-02  
**Repository:** `J:\Iravya\Bidmi`  
**Overall verdict:** **NOT RELEASE READY**. The final full guarded browser run is green, core synthetic billing/database checks pass, and the specific incomplete Iravya flow was fixed and retested. Broad acceptance of every screen, action and security edge case is not complete. External Razorpay Test Mode and production deployment are blocked by missing operator evidence.

## Verdicts

| Area | Verdict | Evidence / limitation |
|---|---|---|
| Local functionality | **PARTIAL PASS** | Backend suite 271/271; full guarded browser suite 63 pass, 0 fail, 2 covered skips, with both skipped scenarios passing in the dedicated production stage. Not every module/page/action was exercised. |
| Iravya Procurement | **PASS for tested offer/PO path; otherwise partial** | Five focused Chromium tests pass, including vendor administration, L1–L3 independent vendor/price/treatment persistence, buyer visibility/selection, PO snapshots and approval. Not every partial/unavailable-tier, historical-data, search/pagination or post-issuance edit combination was exercised. |
| Buyer Portal | **PARTIAL** | Authenticated route smoke (28 Buyer route patterns) and RFQ/PO lifecycle passed; billing/organization checks passed. Registration covered one synthetic path. Password reset, full notification, history/filter/pagination/error-state and responsive coverage are incomplete. |
| Regular Vendor Portal | **PARTIAL** | RFQ/quotation/award/PO acknowledgment and tenant/role checks passed. Responsive login smoke across three identities passed. Not every PO action, document, profile, notification and RFQ response edge case was exercised. |
| Platform Admin | **PARTIAL** | MFA, billing oversight, plan draft review, Iravya Vendor create/edit/activation, route smoke passed. Full buyer/vendor administration, search/filter/pagination, audit-history and every action/dialog not covered. |
| Razorpay synthetic integration | **PARTIAL PASS** | Backend tests cover fake-provider reservation/idempotency, signed webhook inbox, duplicate/replay safety, activation gating, renewals and entitlement guards; browser checkout remains blocked. Full provider behavior is synthetic. |
| External Razorpay Test Mode | **BLOCKED** | Status-only preflight not ready; approvals, four provider Plan IDs, isolated Test credentials, webhook signing/configuration and supporting evidence are missing. No provider calls made; Live Mode disabled. |
| Production deployment | **NO-GO** | Release preflight fails closed; environment, approvals, backup/restore, migration evidence, provider Plan ID existence, monitoring/deployment evidence and commercial policy are missing. No production or shared database was accessed. |

## Feature-to-test coverage matrix

| Feature/workflow | Existing verification used | Result |
|---|---|---|
| Platform Admin authentication/MFA | `phase14-authenticated-local`, `authenticated-route-smoke` | PASS in covered paths |
| Buyer registration/login/session and organization settings | `phase31-real-registration`, `phase14-authenticated-local` | PASS in covered paths |
| Buyer billing and blocked checkout state | `phase14-authenticated-local` | PASS; no provider checkout |
| Platform plan draft and review status | `phase14-authenticated-local` | PASS for draft workflow only |
| Platform Iravya Vendor create/edit/activate/search/persistence | `iravya-procurement-po-lifecycle.spec.js` | PASS in covered path |
| Buyer UI logout and session invalidation | `phase14-authenticated-local.spec.js` | PASS; UI logout cleared local auth and old token returned 401 |
| Unauthorized sourcing surfaces / Iravya vendor boundary | `authenticated-route-smoke`, `phase14-authenticated-local` | PASS after correcting stale route assertion |
| Buyer Procurement request/offer comparison/selection | Iravya PO lifecycle spec | PASS in tested tier combinations |
| L1/L2/L3 vendor/price/GST treatment and refresh persistence | Iravya PO lifecycle spec | PASS; no GST rate entry/calculation in tested UI |
| Vendor-specific POs, selected unit price and approval/issuance path | Iravya PO lifecycle spec | PASS for covered combinations |
| Vendor PO PDF content (vendor, item, quantity, unit price, line amount, GST treatment) | Guarded Chromium extracts authorized PO exports and issued email attachments | PASS for tested exclusive and inclusive tiers; no unsupported GST total |
| Standard Buyer/Vendor RFQ, quotation, award and PO acknowledgment | `procurement-workflow.spec.js`, `buyer-rfq-ui-lifecycle.spec.js` | PASS for covered path |
| Authenticated Buyer/Vendor route rendering | `authenticated-route-smoke.spec.js` | PASS for enumerated route patterns |
| Browser login form validation at desktop/tablet/mobile | `vendor-portal.spec.js` | PASS for listed viewports |
| Billing/provider lifecycle, webhook/replay/tenant guards | backend full isolated suite | PASS for tested synthetic cases |
| Migration application, data preservation and restore rehearsal | 97-migration fresh cluster; procurement rehearsal | PASS for rehearsed fixtures |
| Database concurrent edits/idempotency across every domain | selected backend tests | PARTIAL; not exhaustively tested across all modules |
| Keyboard/focus/accessibility automation and full responsive product audit | targeted pricing/accessibility smoke and browser flows | PARTIAL / NOT TESTED across all screens |
| External Razorpay Test Mode | status-only preflight | BLOCKED |
| Production deployment/restore certification | release preflight only | BLOCKED / NO-GO |

## Test evidence and counts

| Command / run | Result | Exit |
|---|---:|---:|
| `backend: npm test` (fresh isolated PostgreSQL) | 271 pass, 0 fail, 0 skipped; 97 migrations applied | 0 |
| Focused guarded Chromium `iravya-procurement-po`, final rerun | 5 pass, 0 fail, 0 skipped | 0 |
| Focused guarded Chromium `authenticated-route-smoke`, corrected assertion rerun | 8 pass, 0 fail, 0 skipped | 0 |
| Full guarded Chromium plus production bundle, before final assertion corrections | 61 pass, 2 fail, 2 skipped in standard groups; production-bundle cases 2 pass | 1 |
| **Final full guarded Chromium run** | **63 passed, 0 failed, 2 skipped; production-bundle stage 2/2 passed** | **0** |
| Backend isolation policy | 5 pass | 0 |
| Backend release-gate policy | 6 pass | 0 |
| Backend migration-safety policy | 3 pass | 0 |
| Billing release-config preflight policy tests | 5 pass | 0 |
| Prisma validation | valid | 0 |
| Backend TypeScript check | pass | 0 |
| Frontend ESLint | pass | 0 |
| Frontend production build | pass | 0 |
| Backend production bundle | pass | 0 |
| Populated procurement migration rehearsal and restore | pass; restore verified, 0 FK violations | 0 |
| Backend production dependency audit (offline cache) | 0 vulnerabilities | 0 |
| Frontend production dependency audit (offline cache) | 0 vulnerabilities | 0 |
| `node --check` on changed E2E specs | pass | 0 |
| Status-only `backend: npm run release:preflight` | not ready; missing evidence listed below | 1 (expected fail-closed) |

The final full browser run covered the entire existing guarded suite on a fresh PostgreSQL cluster. It reported 63 pass, 0 fail and 2 skips; both skipped generic-login/session cases were exercised in the separate production-bundle stage and passed (2/2), so there are no unaccounted skips. Earlier failures were root-caused and corrected: route smoke targeted a now-active vendor directory instead of the retired sourcing-assignment API; a custom select click raced Ant Design rerenders; a same-request query refetch erased unsaved L2/L3 values; a vendor rename assertion queried before its PUT completed; and the PDF regression initially had missing Playwright fixture scope before exposing the line-treatment persistence defect. The final run includes route, session, role, billing, vendor, procurement and issued PO PDF content cases; no unexpected browser errors or failed API assertions were reported. The Vite development proxy logged transient `ECONNABORTED` websocket messages while the harness restarted its isolated API between groups; browser tests themselves recorded no unhandled page errors.

Two initial disposable-database runs were sandbox-denied when binding loopback ports (`EACCES`); rerunning the guarded browser and migration-rehearsal harnesses with authorized host-side loopback permission completed successfully. A syntax-check invocation from the wrong directory returned module-not-found; rerunning from `frontend` passed. These were harness/command setup errors, not application defects.

## Confirmed defects and fixes

1. **[High] PO approval submitted an invalid quantity.** The Iravya PO edit form suppressed the quantity field together with legacy GST-rate controls. Its serializer still sent the absent field, producing `lineItems.0.quantity` as null and a 400 response. Quantity now remains editable/rendered for Iravya POs; focused Chromium confirms persisted quantity and successful approval.
2. **[High] PO detail hid the selected GST treatment.** The page read a partial `Form.useWatch` object and lost persisted `gstInclusive`; inclusive POs appeared exclusive. Display data now merges persisted line values with watched edits. The PO page also labels Iravya-origin POs as “Iravya Procurement PO” and the focused case confirms “Included in price.”
3. **[Medium] Offer form retained a redundant item-level GST checkbox.** Removed it in favor of per-tier mutually exclusive GST Inclusive/GST Exclusive controls. DTO and save path no longer write the legacy item-level flag. No tax rates or tax totals are introduced; exclusive guidance says GST is extra where applicable.
4. **[High] Buyer offer language could imply tax-inclusive totals for exclusive prices.** Reworded to “Offer amount” and explicit GST treatment; PO PDF uses GST treatment language and indicates tax amount is not calculated.
5. **[Test defect] Outdated route-smoke assertion rejected the current vendor directory.** Changed the check to verify the retired sourcing-assignment API remains unavailable. Fresh route-smoke rerun passed 8/8.
6. **[Test reliability] E2E tier selection lacked a selected-state synchronization check.** The test now waits for the chosen native radio value to be checked before saving. Focused run passed 5/5.
7. **[Test isolation] Browser fixtures reused a request between tests with incompatible initial state.** Added a separate unpriced multi-item request for complete-tier/partial-offer scenarios.
8. **[High] Same-request refetch erased unsaved offer edits.** The platform pricing page initialized its form whenever the query response object changed, including after partial-save invalidation/refetch. Initialization now runs once for each request ID. The final Chromium run verified the partial L1 save followed by independent L1/L2/L3 edits and buyer PO creation.
9. **[Test reliability] Ant Design option click raced list rerenders.** The E2E helper now selects the visible filtered option with ArrowDown/Enter; CRUD and tier persistence pass in the final full run.
10. **[Medium] Iravya PO PDF clipped its GST-exclusive treatment.** The 56-point treatment column truncated “GST extra where applicable.” It now prints concise per-line “Inclusive”/“Exclusive” values with an explanatory legend, while totals remain explicitly “Offer amount (GST not calculated).” Chromium text extraction now verifies Vendor, item, quantity, unit price, line amount and GST wording.
11. **[High] Editing an Iravya PO dropped its GST treatment before approval and issuance.** The PO edit flow replaces line rows; its server update copied awarded identity/price but omitted the stored tier treatment. The update now preserves the selected treatment and associated tax metadata from the existing line snapshot. A guarded browser assertion verifies the issued PO and emailed PDF retain inclusive treatment.

## Changed files for this QA task

- `backend/test/seed-iravya-demo.mjs` — isolated unpriced request fixture.
- `backend/src/modules/iravya-procurement/service.mts` — stop mutating the legacy item GST flag during offer save; retain tier-level treatment.
- `backend/src/modules/iravya-procurement/validation.mts` — remove legacy item-level flag from offer DTO.
- `backend/src/modules/purchase-order/pdf.mts` — show non-clipped Iravya GST treatment and explicit non-calculated offer amount in PDFs.
- `backend/src/modules/purchase-order/service.mts`, `backend/src/modules/purchase-order/types.mts` — preserve the awarded GST treatment and tax metadata when an editable PO line is replaced.
- `frontend/src/views/Platform/IravyaProcurement/Detail/index.jsx` — tier-specific GST treatment choices and guidance; remove legacy checkbox.
- `frontend/src/views/Buyer/IravyaProcurement/ViewRequest.jsx` — clear offer amount and GST treatment labels.
- `frontend/src/views/Buyer/PurchaseOrderDetail/index.jsx` — preserve PO quantity and persisted GST fields, clarify origin/treatment labels.
- `frontend/e2e/iravya-procurement-po-lifecycle.spec.js` — isolate fixtures, assert UI/API behavior and selected radio state, cover quantity/GST/price in PO details and extracted PDFs.
- `frontend/e2e/authenticated-route-smoke.spec.js` — assert the retired API path rather than the active vendor directory.
- `frontend/e2e/phase14-authenticated-local.spec.js` — exercise UI logout and token invalidation.

## Database and security findings

- All 97 checked-in migrations applied to multiple fresh disposable PostgreSQL clusters. A populated migration rehearsal verified backup/restore and zero referential-integrity violations for its covered fixture set.
- The full backend suite and isolation policy passed. Existing tests cover organization scoping, role guards, duplicate/idempotent billing operations, webhook signature/replay protections, upload ownership and fake email delivery in selected paths.
- No shared/development/production database was queried or changed; no production or third-party attack testing was performed.
- Static/offline production dependency audits report zero known vulnerabilities in the available npm advisory cache. This is not a current online advisory check.
- This task did not perform a complete penetration test, exhaustive IDOR matrix, CSRF/XSS fuzzing, full upload abuse test, or cross-tenant concurrency audit.

## Razorpay preflight and missing operator inputs

Status-only preflight returned `ready: false`. Live Mode is disabled. Missing statuses include: Razorpay Test Mode configuration/approval; BASIC monthly/yearly and BUSINESS monthly/yearly provider Plan IDs and their approval; billing-interval, subscription-term, trial, renewal/recovery, cancellation, tax, invoice, plan-change and entitlement-activation approvals; commercial policy and checkout/cancellation provider gates; webhook signing; backup/restore, migration, deployment/monitoring and provider Plan ID existence evidence. The email worker remains disabled. Synthetic test Plan IDs and approval references are test fixtures only and are not evidence of provider configuration. No Razorpay API call, checkout, subscription creation or external webhook was sent.

## Remaining untested workflows and release blockers

- Complete UI tests for password reset, session expiration across all roles, Buyer notifications/invoice history, search/pagination and empty/error/loading behavior across all modules. Buyer UI logout, billing history access, plan-change review-only wording and platform plan/test-mode reviews have covered synthetic cases.
- Exhaustive Platform Admin CRUD/filters, audit history and every visible action/dialog; exhaustive regular Vendor profile/document/notification and all supported PO actions.
- Iravya partial offer completion, all unavailable-tier/subscription combinations, same-vendor-across-all-tiers, historical issued PO immutability under every later edit, concurrency conflict/repeated submit stress and complete mobile/tablet/accessibility audit.
- Full application-wide accessibility, responsive and security verification remains incomplete despite the final guarded suite passing; historical issued PO immutability under later source edits is not exhaustively verified.
- Online dependency advisory audit, exhaustive security testing, real restore certification and production deployment evidence remain outstanding.
- Razorpay Test Mode operator approvals, four verified provider Plan IDs, isolated test credentials, signed webhook endpoint/settings and commercial/tax/invoice evidence are required before any external Test Mode execution.

**Release decision:** local code checks and selected synthetic flows are encouraging, but application-wide acceptance criteria are not met. Production is **NO-GO**; external Razorpay Test Mode is **BLOCKED**.

## Phase 53 — critical gap closure and Razorpay operator checklist (2026-11-03)

### Evidence added this phase

- Changed issued Iravya PO PDF export to return the persisted generated issuance document for ISSUED, ACKNOWLEDGED and DELIVERED POs. Draft PDFs continue to be generated from the current draft. This prevents export from silently regenerating an issued document from later live Vendor/offer data; the focused regression compares the exported PDF bytes with the exact PDF captured at issuance.
- Phase 53 files changed: `backend/src/modules/purchase-order/service.mts` and `frontend/e2e/iravya-procurement-po-lifecycle.spec.js`, in addition to this report. No schema or migration changed.
- Focused Playwright group `iravya-procurement-po`: final **5 passed / 0 failed / 0 skipped**, exit 0, fresh disposable PostgreSQL. Two preceding complete attempts exposed harness time-budget limits (4/1/0, exit 1; then 3/2/0, exit 1). Trace evidence showed the multi-step case exceeded 90 seconds after successful selection, and the three-PO approval/issuance case exceeded 180 seconds while navigating between POs. Their budgets are now evidence-calibrated to 180 and 360 seconds respectively; the subsequent full focused group completed with all five tests passing. A corrupted retained trace appeared in the failed attempt, but did not recur in the passing run.
- Backend full isolated suite: **271 passed / 0 failed / 0 skipped**, exit 0, fresh disposable PostgreSQL.
- Backend TypeScript check: `npx tsc --noEmit --pretty false`, exit 0. Backend production build `npm run build`, exit 0. Frontend ESLint `npm run lint`, exit 0. Frontend production build `npm run build`, exit 0. Playwright spec syntax check `node --check e2e/iravya-procurement-po-lifecycle.spec.js`, exit 0.
- The complete guarded Chromium suite and separate production-bundle browser cases were **not rerun in Phase 53**. Phase 52 evidence remains 63 passed / 0 failed / 2 covered skips, plus production bundle 2 passed / 0 failed / 0 skipped; it is historical, not a Phase 53 run.
- Phase 53 database evidence used only the guarded disposable PostgreSQL harness (fresh DB, all 97 migrations applied) for Playwright and the backend suite. No shared/development/production DB or external provider was accessed.
- Razorpay status-only `npm run release:preflight`, exit 1 (expected fail-closed). `liveModeDisabled=VALID`; Test Mode and all provider/commercial/operational prerequisites remain missing. The command does not contact Razorpay.

### Phase 53 focused coverage status

| Priority workflow | Evidence/status |
|---|---|
| Same Vendor across L1/L2/L3, independent tiers, prices, GST treatments, refresh persistence | PASS in focused browser group: one item uses the same Vendor in all tiers; another uses two distinct Vendors. Prices and GST treatments persist across refresh. |
| Missing/partial offer and unavailable tier | PARTIAL: the focused group verifies an L1-only partial offer cannot be accepted. An explicit unavailable-tier state across all three tier cards remains untested. |
| Buyer selection and PO Vendor/unit price/GST/PDF | PASS in focused browser group for Buyer-visible Vendor, same selected Unit Price/quantity/GST treatment, multi-Vendor POs, approval/issuance, and issued PDF equality with the fake email attachment. No GST rate or unsupported tax total was added. |
| Historical issued PO immutability under later Vendor/offer edits | **PARTIAL**: issued PDF export now uses the persisted issuance file and the browser regression checks its exact bytes against the issuance email attachment. It does not yet edit the Vendor and source offer after issuance and compare every PO detail/API field; that complete mutation scenario remains unverified. |
| Concurrent offer edits and duplicate submissions | NOT TESTED this phase. Existing locking/idempotency code is not counted as runtime evidence. |
| Buyer/Vendor cross-tenant denial | Existing isolated procurement/auth browser/API coverage remains evidence from Phase 52; no additional full role × resource matrix was run this phase. |
| Platform admin audit/critical actions; Buyer expiry/reset/billing-history; mobile/tablet/a11y | NOT TESTED this phase; Phase 52 report gaps remain. |

### Phase 53 final verdicts

| Area | Verdict | Evidence boundary |
|---|---|---|
| Local functionality | PARTIAL PASS | Backend suite and relevant builds/checks pass; no application-wide acceptance claim. |
| Iravya Procurement | PARTIAL PASS | Focused lifecycle group passes 5/5. Post-issuance source-edit immutability, concurrent conflicts/idempotency stress and unavailable-tier matrix remain open. |
| Buyer Portal | NOT REASSESSED | Relevant Buyer selection and PO views covered in the focused lifecycle; Phase 52 gaps for session expiry/reset/billing history remain. |
| Regular Vendor Portal | NOT REASSESSED | No Phase 53 vendor-portal-specific run. Phase 52 coverage remains in the historical evidence above. |
| Platform Admin | PARTIAL PASS | Iravya Vendor CRUD and pricing actions passed; audit history, broader plan/billing action coverage and all permissions were not rerun. |
| Razorpay synthetic integration | NOT REASSESSED | Phase 52 synthetic coverage remains historical; no Phase 53 synthetic provider lifecycle run. |
| External Razorpay Test Mode | BLOCKED | Status-only preflight exit 1; required inputs remain missing; no provider API calls were made. |
| Production deployment | **NO-GO** | Critical coverage remains incomplete and commercial/provider/operational release evidence is missing. |

### Razorpay Test Mode operator checklist

No amounts, provider identifiers, approval references or payment evidence are supplied by this QA run. Operators must record approved source documents and verified values before configuring the isolated Test Mode environment.

| Item | Required operator input/evidence | Status |
|---|---|---|
| BASIC monthly | Approved amount/currency, effective date and commercial decision reference | BLOCKED — missing |
| BASIC yearly | Approved amount/currency, effective date and commercial decision reference | BLOCKED — missing |
| BUSINESS monthly | Approved amount/currency, effective date and commercial decision reference | BLOCKED — missing |
| BUSINESS yearly | Approved amount/currency, effective date and commercial decision reference | BLOCKED — missing |
| Subscription intervals and terms | Approved monthly/yearly intervals and provider cycle counts/term policy | BLOCKED — missing |
| Razorpay Test Mode | Separate `rzp_test_` credentials, secure secret storage, authorized environment owner and explicit Test Mode approval reference | BLOCKED — missing |
| Four Razorpay Plan IDs | One provider-verified `plan_…` ID mapped uniquely to each plan/interval above; retain operator verification evidence | BLOCKED — missing |
| Webhook | Authorized HTTPS endpoint URL, configured event list, isolated webhook signing secret, verified HMAC and replay handling | BLOCKED — missing |
| Payment and entitlement activation | Approved verification source and activation decision; prove subscription/payment linkage and tenant entitlement mapping with synthetic evidence | BLOCKED — missing |
| Trial | Decision on enablement, duration, organization limit, payment-method requirement and post-expiry behavior | BLOCKED — missing |
| Renewal/failure | Retry schedule, grace period, restriction behavior and recovery rules | BLOCKED — missing |
| Cancellation | Effective timing, reactivation rules and retention behavior | BLOCKED — missing |
| Tax and invoices | Approved tax mode/source/place-of-supply policy and compliance reference; invoice issuer, authoritative document, numbering and compliance rules | BLOCKED — missing |
| Plan changes | Effective timing, proration and over-quota behavior; review approval remains review-only and is not provider plan-change completion | BLOCKED — missing |
| External-test authorization | Separate written authorization naming the isolated Test Mode account, approved plan IDs, permitted test actions and test window | BLOCKED — not provided |
| Release operations | Verified disposable migration/backup restore evidence, authorized deployment host, TLS/health/worker/monitoring/rollback checks | BLOCKED — missing |

Keep `BILLING_PROVIDER_MODE` out of Live Mode and keep Live Mode authorization disabled. Do not enable checkout or call provider APIs until all preflight checks are valid and the external-test authorization is recorded. Use only the authorized Test Mode account for subsequent provider verification.

## Phase 54 — procurement concurrency, issued PO integrity, and final regression (2026-11-03)

### Work completed and defects

- **[High] Concurrent offer edits did not produce a visible conflict.** The API rejected a stale save, but the frontend Axios/RTK error normalization could present the status as `CUSTOM_ERROR`, so the conflict handler did not reliably recognize it. The pricing page now recognizes the conflict response, retains the losing editor's unsaved values, shows a persistent warning, and keeps the updated request version after a successful save.
- **[High] Issued Iravya PO vendor display depended on the live Vendor record.** Added a nullable `vendor_name_snapshot` column and save it atomically with issuance. Buyer PO list/detail prefer the saved name. Issued-PDF export returns the persisted issuance file and fails closed when it is missing rather than generating a replacement.
- **[Test reliability] Vendor CRUD filled an unscoped modal locator; the synthetic Vendor profile supplied null/invalid values to the edit API.** Scoped form fields to the active dialog and used valid synthetic contact/category/tax identifiers. This was a test setup issue, not a Vendor form defect.
- **[Test isolation] The concurrency fixture initially overlapped a later unpriced-request scenario.** It now uses the already-priced synthetic request and restores the original offer values even if an assertion fails.

### Procurement evidence

The final focused `iravya-procurement-po` group passed **6/6, 0 failed, 0 skipped**, exit 0, against a fresh disposable PostgreSQL cluster. The expanded concurrent-save test also passed in this final focused run after the full browser run (no application-source changes followed the full run).

| Scenario | Result | Evidence boundary |
|---|---|---|
| Two Platform Admin browser contexts save different L1 prices against one request version | PASS | One save succeeds, the stale save returns 409 with the expected conflict body; losing form value remains visible with a persistent warning. L1 Vendor/GST and L2/L3 Vendor/price/GST persist. |
| Rapid repeated Save actions by the winning editor | PASS | Two further saves each return 200; original fixtures are restored before downstream tests. |
| Buyer tier selection and duplicate concurrent retry | PASS | Existing duplicate same-tier POSTs return no new POs; PO count remains one per selected Vendor/item. Competing offer edits with different payloads reject stale writes. No caller-supplied idempotency-key contract exists on these procurement routes, so identical-key/different-key behavior is not separately applicable or claimed. |
| PO approval/issuance retries | PASS | Repeated approval is rejected after its first transition; two concurrent retries after issuance return the existing issued state without resending. The fake email capture contains one issuance email. |
| Issued PO vendor/price/quantity/GST integrity | PASS for exercised state changes | A source Vendor rename succeeds after issuance; Buyer/API keep the original Vendor snapshot. Source offer edits after selection and financial edits to the issued PO are rejected. Unit Price, quantity, and GST treatment remain unchanged. |
| Issuance PDF and email attachment | PASS | Exported PDF bytes equal the persisted PDF captured in the fake email; extracted text includes Vendor, item, quantity, price and GST treatment. No PO PDF is regenerated after issue. |
| Vendor/tier matrix | PASS for covered matrix | Same Vendor across all tiers and distinct Vendors across tiers; multi-item and multi-Vendor selection; L1/L2/L3 independent prices/treatments and refresh persistence; partial L1-only offer is not selectable until complete. |
| GST and price validation | PARTIAL | UI uses only Inclusive/Exclusive labels and does not add a tax rate or unsupported tax amount. API/browser suite covers positive decimal price persistence and invalid offer rejection; exhaustive zero/negative/precision boundary matrix was not run in this phase. |
| Missing issuance PDF behavior | NOT TESTED at runtime | Code path returns 404 for a missing persisted issuance file; no destructive document deletion was used to exercise it. |

The new migration is additive and nullable. Fresh isolated databases successfully applied all **98** migrations, including `20261103120000_purchase_order_vendor_snapshot`. Existing historical rows are not backfilled: legacy issued POs without a stored snapshot can still render the current Vendor name in the UI, while their persisted PDF remains authoritative. This is a historical-data limitation until an authorized backfill source is approved.

### Final regression results

| Check | Final result | Exit |
|---|---:|---:|
| Full backend suite on disposable PostgreSQL | 271 passed, 0 failed, 0 skipped | 0 |
| Full guarded Chromium runner | 64 passed, 0 failed, 2 skipped | 0 |
| Separate production-bundle browser cases | 2 passed, 0 failed, 0 skipped | 0 |
| Focused Procurement browser rerun after the full suite | 6 passed, 0 failed, 0 skipped | 0 |
| Frontend lint | Passed | 0 |
| Frontend production build | Passed | 0 |
| Backend typecheck | Passed | 0 |
| Backend production build | Passed | 0 |
| Prisma validation | Passed | 0 |
| Migration safety audit | 3 passed, 0 failed, 0 skipped | 0 |
| Isolation policy | 5 passed, 0 failed, 0 skipped | 0 |
| Release-gate policy tests | 6 passed, 0 failed, 0 skipped | 0 |
| Status-only Razorpay release preflight | `ready:false`; Live Mode disabled; required Test Mode/commercial/provider inputs missing | 1 (expected fail-closed) |
| Evidence-backed `release:check` | Not run: command requires an operator-approved environment evidence JSON; invocation without that artifact exits 2 with usage | 2 |

The two guarded-suite skips are the authenticated Buyer production-bundle session case and secure generic tenant-login case. Both were run separately against the isolated production bundle and passed. The production-bundle cases are included in the reported full-run aggregate of 64 passes; they are also called out separately above. All browser/PostgreSQL work used synthetic accounts, fake email transport and fresh disposable clusters. No shared/development/production database or external Razorpay API was contacted.

### Coverage and release verdicts

| Area | Phase 54 verdict | Remaining evidence gaps |
|---|---|---|
| Local functionality | PARTIAL PASS | Regression suites pass, but application-wide acceptance and deployment/operations evidence are not complete. |
| Iravya Procurement | PARTIAL PASS | Concurrency, repeated save/selection/approval/issuance, Vendor snapshot and issuance PDF paths pass. Exhaustive invalid-price matrix, missing-document runtime case, older-row snapshot backfill and every subscription/availability combination remain open. |
| Buyer Portal | PARTIAL PASS | Procurement selection/PO views, Core billing and cross-tenant denial covered. Exhaustive Buyer history, session expiry/password reset, notification states and every empty/error/loading state remain incomplete. |
| Regular Vendor Portal | PARTIAL PASS | RFQ quotation, issued PO acknowledgement, responsive login/routes and authorization checks pass. Exhaustive document upload/management, notifications and all supported PO actions remain unverified. |
| Platform Admin | PARTIAL PASS | Iravya Vendor CRUD, plan management, billing/Test Mode controls and selected audit checks pass. Full audit-history review, all actions and permission combinations remain incomplete. |
| Razorpay synthetic integration | PASS for tested synthetic flows | Backend synthetic billing suite and synthetic Test Mode enable/disable browser case pass; this is not provider evidence. |
| External Razorpay Test Mode | BLOCKED | No isolated credentials/approval, four verified Provider Plan IDs, webhook URL/signing secret, commercial policy evidence or external-test authorization. No provider calls made; Live Mode remains disabled. |
| Production deployment | **NO-GO** | External billing configuration and approvals, environment migration/backup/restore evidence, authorized deployment and operations/monitoring/rollback evidence are missing. The operator-evidence release check cannot be completed from this workspace. |

**Procurement acceptance:** PARTIAL PASS. High-risk concurrency and issued-document integrity scenarios now have runtime evidence, but the gaps above prevent claiming complete Procurement or application-wide release acceptance.

## Phase 55 — final Procurement risk closure and Razorpay/release operator readiness (2026-11-03)

### Historical issued PO snapshot inventory

**Status: BLOCKED / NOT MEASURED.** No authorized read-only environment identity or access approval was supplied for historical inspection. No shared, development, staging, or production database was queried. The number of older issued Iravya POs with a null `vendorNameSnapshot` is therefore unknown; no names were inferred from current Vendor records and no data was backfilled.

Safe auditable procedure once an authorized target is named: obtain a separately approved read-only connection and record database identity, snapshot timestamp, query and result hash; inventory only issued Iravya POs whose snapshot is null; reconcile each row only against authoritative issuance-time evidence (persisted issuance PDF, immutable email attachment/archive, or approved external issuance record). Never use the current Vendor name as evidence. Have a second reviewer approve each source-to-PO mapping; leave ambiguous rows null. Trial the proposed updates on a restored isolated clone, record before/after counts and hashes, then separately authorize a narrowly scoped transaction that updates only still-null snapshots and records PO ID, source evidence hash, reviewer, timestamp and change ticket. Verify post-counts and PDF bytes, retain rollback/backup evidence, and make no edits to issued PDFs.

### Focused boundary verification

- Added `validation-boundaries.test.mts`: Unit Price `0.01`, `1.23` and the supported maximum `9999999999999.99` are accepted; zero, negative, excess precision, malformed/scientific notation and values above the maximum are rejected. Incomplete offers can be saved where valid, but a missing/unavailable tier cannot be selected. **7 focused unit tests passed, 0 failed, 0 skipped; exit 0** (including 4 existing readiness tests).
- The guarded Phase 31 harness now assigns uploads to its disposable cluster directory. The Iravya PO browser flow removes one issued test PDF from that isolated directory after verifying the emailed attachment equals the exported persisted PDF bytes; it then checks export returns 404, a repeated issue does not resend or regenerate, and the file remains absent. Guarded browser group passed **6/6, 0 failed, 0 skipped; exit 0** on a fresh disposable PostgreSQL cluster. The missing persisted-PDF scenario ran inside the existing L3 issuance workflow: the file was absent after deletion, both exports returned 404, and retrying issuance returned the already-issued result without email resend or file regeneration.
- No production data, historical row, or issuance document was changed.

### Razorpay Test Mode operator actions

**External Test Mode: BLOCKED. Live Mode remains disabled; no provider calls were made.** Complete these actions in order and retain approval references and verification evidence:

| Owner | Required operator input/action | State |
|---|---|---|
| Finance | Approve BASIC monthly, BASIC yearly, BUSINESS monthly and BUSINESS yearly prices: currency, amount, effective date, billing interval/cycle count and commercial approval reference for each | BLOCKED — values/approvals not supplied |
| Finance + Platform Admin | Approve subscription term, trial enrollment/expiry, renewal retries/grace, failed-payment restrictions, cancellation timing/reactivation/retention, plan-change timing/proration/over-quota rules, and entitlement activation source/policy | BLOCKED |
| Finance / tax owner | Approve tax treatment, authoritative rate/source and place-of-supply rules; invoice issuer, authoritative invoice record, numbering and compliance rules | BLOCKED |
| Platform Admin | In the isolated Test Mode account, verify four Razorpay Plan IDs against the approved plan/interval/price and record account, operator, timestamp and evidence. Map each ID to exactly one of the four local plan prices. Do not approve or enable checkout before Finance approvals | BLOCKED — four IDs not supplied |
| Infrastructure / security | Provision isolated `rzp_test_` key ID and secret in approved secret storage; record secret reference and rotation owner (never put secret values in this report or evidence JSON) | BLOCKED |
| Infrastructure / security | Configure the authorized HTTPS webhook endpoint and event list, store its signing secret securely, and verify HMAC, replay protection, delivery monitoring and redacted logs in the isolated environment | BLOCKED — endpoint and signing secret not supplied |
| QA / Platform Admin | Confirm isolated test tenant/environment, fake email transport, test data reset, and synthetic entitlement/payment/invoice evidence for trial, renewal, failure, cancellation and invoice cases | BLOCKED |
| External-test approver | Provide separate written authorization naming Test Mode account, time window, plan IDs, allowed provider actions and spend/test limits | BLOCKED — authorization not supplied |

The existing release status preflight reported `ready:false` with Live Mode disabled and missing Test Mode/configuration approvals. No external Razorpay API calls or real webhooks were made. Review approval for a plan-change request is not provider plan-change completion.

### Release gate evidence

The existing command is `npm run release:check -- <operator-approved-environment-evidence.json>` (run from `backend`). Its actual top-level evidence shape is `source`, `environment`, `schemaDrift`, `backup`, `populatedRehearsals.scenarios`, and `deployment`. The 24 scenario IDs and migration names are sourced directly from `backend/test/release-gate-policy.mjs`.

A non-approving schema skeleton is at [BIDMI_RELEASE_EVIDENCE_TEMPLATE.json](BIDMI_RELEASE_EVIDENCE_TEMPLATE.json). It deliberately uses empty approval references, false verification flags, empty hashes and `NOT_RUN` scenario statuses; it is a template and cannot pass the release gate. Operators must replace fields only with evidence they actually approved and collected. The existing release policy still checks the audited 80-entry source manifest and flags unreviewed/untracked migration state; do not alter the manifest or populate evidence to bypass these controls. No successful backup, restore, deployment, or monitoring evidence is claimed.

### Phase 55 verdicts

| Area | Verdict | Evidence / blocker |
|---|---|---|
| Iravya Procurement | PARTIAL PASS | Unit-price/tier boundaries pass focused tests; persisted issuance-PDF absence case pending focused browser result. Historical null-snapshot count is blocked for lack of authorized DB target. Prior Phase 54 concurrency, snapshot immutability and normal issuance PDF evidence remains valid. |
| Razorpay synthetic integration | PASS for existing synthetic coverage | Prior Phase 54 synthetic integration evidence only; this phase made no provider calls. |
| External Razorpay Test Mode | BLOCKED | Finance approvals, four verified Test Mode plan IDs, isolated credentials, webhook configuration and separate external-test authorization are missing. |
| Production deployment | NO-GO | Historical inventory authorization, operator release evidence, backup/restore/deployment/monitoring evidence and Razorpay approvals remain missing. |

## Final production release checkpoint — 2026-11-04

**Final verdict: PRODUCTION NO-GO. No push, deployment, migration, or production data operation was performed.** The full local synthetic billing and regression evidence is recorded in `BIDMI_LOCAL_BILLING_E2E_REPORT.md`; it does not replace server or provider evidence.

| Gate | Current evidence |
|---|---|
| Release source | Local branch `main`, HEAD `5ac9a39da5aa045d1e3a7ec76167725da3843f55`; working tree has 151 tracked changes and 162 untracked paths, none staged. Not a reviewable release commit. The local `origin/main` tracking ref matches this SHA but was not fetched. |
| Deployment workflow | `.github/workflows/deploy.yml` builds and publishes GHCR artifacts and deploys by SSH from pushes to `main` into GitHub Environment `production`; its actual protection/reviewer state is not accessible here. SSH host/user/key are GitHub secrets; no authorized server session or verified host key is available in this workspace. |
| Server and isolation | NOT VERIFIED. Read-only requests to the configured public `/health` and `/api/v1/health` endpoints received no HTTP response. Server OS, revision, services, database, storage, environment, tenant data, and isolation from other applications remain unknown. Local `infra/.env.production` is absent. |
| Local Docker | BLOCKED. Docker Desktop startup was attempted, but the `desktop-linux` pipe remains absent; WSL and service queries return `E_ACCESSDENIED`. Compose was statically validated only; no staging container was started. |
| Billing/provider | NO-GO. Release config preflight exits 1: Test Mode, six approved plan mappings, approvals, invoice/tax collection, webhook, entitlement, provider existence, and related release evidence are missing. No Dashboard/API access or payment was attempted. Live Mode remains disabled. |
| Database, backup and recovery | NOT VERIFIED on the deployed server. Local 101-migration test results are not server migration evidence. No production/staging backup, isolated restore, schema drift review, RPO/RTO, or rollback rehearsal evidence is present. |
| Migration release manifest | BLOCKED. The checked-in source manifest/release policy expects 80 migrations; the current working tree contains 101 migration directories. No approved source manifest/evidence package for the current release is available. Do not regenerate approval evidence from this dirty tree. |
| Operations | NOT VERIFIED: server HTTPS/TLS, health, worker recovery, email delivery, monitoring/alerts, capacity, and rollback readiness have not been observed. The workflow declares a pre-migration backup and health checks but there is no run evidence. |

### Deployment workflow safety fix

Static inspection found that the deploy workflow could run `fuser -k` against any process occupying ports 3004/8004 and ran host-wide `docker image prune -f`. These actions could affect resources outside BID MI. The workflow now refuses an occupied port without killing its owner and no longer prunes host images. Added `backend/test/deployment-workflow-safety.test.mjs` guards both behaviors. Combined targeted workflow-safety and release-gate policy tests: **7 passed, 0 failed, 0 skipped; exit 0**. No server or unrelated service was touched. The deploy workflow edit remains uncommitted and has not been deployed.

The existing workflow's rollback path is not certified: it snapshots image tags and takes a pre-migration backup, but explicitly does not roll back images after a successful forward migration; restoring the database is destructive and requires a verified recoverable backup. No evidence demonstrates the current server's backup or restore path. The workflow's `main` push trigger makes an unapproved push unsafe while all release gates remain blocked.

The final billing release preflight was rerun with `backend/.env.development`: **ready=false, exit 1**, with `liveModeDisabled=VALID`; provider/Test Mode, all six approved mappings, commercial/tax/invoice approvals, webhook/entitlement, backup, migration, deployment/monitoring and provider evidence remain missing or disabled. `npm run release:check` was not run because it requires operator-approved environment evidence that is not available; no evidence was fabricated.

`git diff --check` reports trailing whitespace in other pre-existing dirty files (including generated Prisma output and `frontend/src/views/Buyer/IravyaProcurement/RequestFormFields.jsx`); those unrelated edits were left untouched.

**Required before reconsidering GO:** freeze/review the exact source and migrations; reconcile the 101-entry chain with an approved source manifest; collect Finance/tax/invoice and six-plan approvals; independently verify Razorpay Test Mode merchant, plans and webhook; provide authorized server/SSH identity and staging isolation evidence; verify server schema, backup and separate restore, monitoring, worker and rollback evidence; pass the release evidence gate; and obtain explicit production release approval. Until then, keep the current server unchanged and do not push to `main`.

## Phase 53 continuation — tenant audit isolation and focused runtime verification (2026-11-05)

### Confirmed defect and fix

- **[High: tenant data exposure]** `GET /bid/rfqs/:rfqId/audit-logs` authenticated a Buyer and checked the audit-log feature, but queried audit rows by RFQ UUID without first confirming that the RFQ belonged to the caller's organization. A Buyer who knew a foreign RFQ UUID could reach that tenant's audit history.
- Fixed `AuditLogService.listForRfq` to require the actor's organization, load the RFQ by both ID and organization ID, and return the existing non-enumerating 404 before reading audit rows when ownership does not match.
- Added `service.tenant-scope.test.mts` to assert that a foreign RFQ is queried only under the caller tenant and that the audit repository is never called. Added the same-owner 200 / foreign-owner 404 assertion to the guarded RFQ authorization browser case.
- This does not alter Iravya's Vendor + Unit Price + GST Inclusive/Exclusive workflow.

### Current verification evidence

All database-backed checks below used the existing guarded runner's newly created disposable loopback PostgreSQL cluster, 101 checked-in migrations, synthetic accounts, and fake email. Each runner shut down and removed its own cluster. SMTP was disabled; provider mode was disabled except for existing isolated suites, which use only the local deterministic fake provider. No shared/development/production database, real SMTP, external payment API, or Live Mode was used.

| Command/group | Actual result | Exit / note |
|---|---:|---|
| `backend: npm test -- --file src/modules/audit/service.tenant-scope.test.mts` | First run: 0 passed / 1 failed because the test expected an incomplete Prisma argument shape. Corrected assertion; rerun: 1 passed / 0 failed / 0 skipped. | 1 then 0 |
| `backend: npm test` | 307 passed / 0 failed / 0 skipped; fresh disposable DB and migrations. | 0 |
| Guarded Chromium `procurement` | 5 passed / 0 failed / 0 skipped, including same-tenant audit read 200 and foreign-tenant audit read 404. | 0 |
| Guarded Chromium `iravya-procurement-po`, attempt 1 | 5 passed / 1 failed / 0 skipped. Five cases passed including concurrent stale-save handling, duplicate selection, tier/Vendor combinations and the L3 issuance/history scenario. First Vendor-admin case timed out waiting for Platform Admin MFA navigation while login was still loading. | 1; runner timing issue |
| Guarded Chromium `iravya-procurement-po`, attempt 2 after login synchronization fix | 5 passed / 1 failed / 0 skipped. Initial five cases passed, including Platform Admin Vendor management; final multi-PO L3 case exceeded its 360-second test timeout while local runner logs showed missed cron/event-loop ticks. | 1; runner timeout, not a failed product assertion |
| Guarded Chromium `pricing-and-public-plans` | 2 passed / 0 failed / 0 skipped. Five viewports: 375, 768, 1024, 1440, 1920px; overflow and accessible-name/heading/image-alt structural assertions passed. | 0 |
| Guarded Chromium `authenticated-local` | 7 passed / 0 failed / 1 skipped. Buyer billing/history, logout token invalidation, Buyer/Vendor boundaries and Platform Admin MFA passed. Production-bundle-only case was skipped in this group. | 0 |
| `backend: npm run typecheck` | Passed. | 0 |
| `frontend: npm run lint` | Passed. | 0 |
| `node --check` for the two changed Playwright specs | Passed. | 0 |

The current Browser run set totals **19 passed / 1 failed / 1 skipped** across its latest group executions (procurement 5/0/0, Iravya 5/1/0, pricing 2/0/0, authenticated-local 7/0/1). The later Iravya retry resolved the login synchronization failure but still hit the long-suite runner timeout. The affected historical-issued-PO case passed in the first attempt; prior Phase 55 also records a complete focused 6/6 Iravya run. These are not represented as a single clean full-suite run.

### Priority coverage status

| Scenario | Current status |
|---|---|
| Historical issued PO after Vendor/source-offer changes; snapshot, price, quantity, GST and persisted PDF integrity | PASS at individual-case level in the first current Iravya attempt and documented Phase 54/55 focused runs. Full latest group remains non-green due separate harness failures above. |
| Concurrent offer edits and stale-save conflict | PASS in current focused Iravya run; duplicate selection and repeated save/issuance idempotency also passed in the current run. |
| Same Vendor across L1/L2/L3, distinct Vendors, and independent price/treatment persistence | PASS in current focused Iravya cases. |
| Partial/missing/unavailable tier handling | API readiness/price-boundary coverage is present and previously passed in Phase 55. No complete browser matrix of every unavailable tier/entitlement combination was run today. |
| Buyer/Vendor cross-tenant access and audit history | PASS for RFQ read/write/quote and audit-history boundary in current guarded procurement browser group. Other resource × role combinations remain partial. |
| Platform Admin actions and audit history | Iravya Vendor create/edit/activate passed in the retry. All Platform Admin action/permission combinations and full audit-trail browsing remain partial. |
| Buyer billing history and session revocation | PASS in current auth browser group for history route and logout invalidation. Natural expiry and full password-reset email/token/replay browser flow were not run today. SMTP stayed disabled. |
| Responsive/accessibility | PASS for public plan/pricing screens at five listed widths and structural accessibility assertions. This does not establish application-wide admin/mobile/screen-reader/axe coverage. |

### Razorpay Test Mode readiness and release decision

The existing operator checklist remains applicable: Finance approval is still required for BASIC monthly/yearly and BUSINESS monthly/yearly prices, currency, billing cycles and commercial policy; operators must supply four separately verified Test Mode Plan IDs; isolated Test credentials and a webhook signing secret/approved endpoint must be provisioned; entitlement, trial, renewal/recovery, cancellation, invoice and tax policies require approval; and a separate written authorization must define allowed external Test Mode actions and limits. None of these approvals or secret/provider values were supplied or inferred in this continuation. No Razorpay API was called; Live Mode remains disabled.

**Final decision: NO-GO for production and BLOCKED for external Razorpay Test Mode.** The tenant audit disclosure defect is fixed and regression-covered. Backend, lint, typecheck and selected browser groups passed, but one current Iravya group attempt remains non-green due a long local runner timeout, password-reset and natural-expiry browser coverage are absent, comprehensive Platform Admin/action coverage is incomplete, and operator/provider/deployment/backup/restore/monitoring/business approvals remain unverified. No deployment or production operation was performed.

### Phase 55 verification results

| Check | Result | Exit |
|---|---:|---:|
| Focused Procurement boundary/readiness unit tests | 7 passed, 0 failed, 0 skipped | 0 |
| Fresh disposable PostgreSQL guarded Procurement browser group | 6 passed, 0 failed, 0 skipped | 0 |
| Browser missing issuance-PDF behavior | PASS — isolated file deletion; export 404 twice; issue retry did not resend or regenerate | Included in the 6 tests |
| Backend TypeScript check | Passed | 0 |
| Frontend lint, including the changed Procurement E2E spec | Passed | 0 |
| Changed JavaScript syntax checks | Passed | 0 |
| Release evidence template structure | Valid JSON; six gate sections; all 24 required populated scenarios present as NOT_RUN with approval/verification fields empty or false | 0 |

No broader backend/browser regression was repeated because this phase changed only focused validation tests, disposable harness isolation, and the guarded Procurement scenario; no application runtime logic changed. Historical snapshot inventory and production/release evidence remain blocked as stated above.
