# BidMI Buyer Portal QA Report

**Status:** In progress  
**Review date:** 2026-12-25  
**Repository:** `C:\DEV\Bidmi`  
**Branch / commit inspected:** `main` / `978cedfbe544393f5e37a8ea79f97c3efcb6446f`  
**Build under test:** current working tree; no product source changes were made for this QA run.

## Scope and method

This QA run covers the buyer organization experience for Procurement Admin, Procurement Staff, and Viewer. Browser interaction is the primary test method, with API responses, database state, route declarations, authorization middleware, plan gates, and existing tests used as supporting evidence. Work is organized around dependent procurement flows so records created in one module can be checked in later modules.

Planned environment: a fresh disposable PostgreSQL cluster bound to loopback, a local frontend/backend, synthetic organizations and users, and fake email capture. External network calls, real email, real invitations, and payment execution are disabled. No shared, staging, or production database will be reset or mutated.

## Implementation facts from source inspection

- `UserRole` has `BUYER` as the buyer account type. Admin, Staff, and Viewer are values of `User.buyerPermission`, not separate top-level account roles.
- `BuyerPermission` contains `PROCUREMENT_ADMIN`, `PROCUREMENT_STAFF`, and `VIEWER`.
- Current Team create and update DTOs accept only `PROCUREMENT_ADMIN` and `PROCUREMENT_STAFF`. The Team form role options omit Viewer, while the schema and authorization/navigation code still define Viewer. A historical migration promotes all `VIEWER` rows to Staff and deactivates two legacy Viewer demo accounts. **Current code, migration, and role expectations disagree; business intent must be confirmed.**
- Buyer routes include pages beyond the navigation cards, including create/edit/detail routes and the legacy PO form. Several plan and permission rules are enforced in API routers rather than route declarations.
- Route-level `permissions` metadata is present on some page declarations. The central router currently passes the required portal role to `ProtectedRoute`; effective role enforcement must therefore be verified in page components and backend APIs, especially by direct URL/API requests.
- Prior repository reports are historical snapshots and are not treated as current test evidence. `docs/qa/buyer-portal-test-report.md` did not exist at the start of this run.

## Test matrix

Access expectations below reflect current code comments, route declarations, and backend middleware. Where implementation sources disagree, the discrepancy is recorded rather than resolved by assumption.

| Module / page / important actions | Admin | Staff | Viewer | Plan / state dependency | Expected result from current implementation | Status | Evidence / defect |
|---|---|---|---|---|---|---|---|
| Home and dashboard: cards, counters, recent activity, links | Read | Read | Read | Buyer session; cards filtered by plan features | Each role sees only applicable navigation and organization-scoped data | Passed (route/dashboard search smoke; role-specific counters and data not tested) | QA-BUYER-002 |
| Create Bid / All Bids / Bid Detail: draft, edit, publish, invite, evaluate, award, cancel, attachments, export | Full lifecycle | Create/edit/publish/evaluate; award/cancel restrictions to verify | Read-only expected | `rfq` | API state and UI controls agree; Staff/Viewer cannot execute prohibited mutations | Passed (Admin create/publish/evaluate/award/cancel; other actions/roles remain open) | QA-BUYER-003; procurement-ui and procurement Playwright runs |
| Vendors: list, detail, search/filter, add/edit, deactivate, export | Manage | Manage | Read-only expected | `vendorPortal` | Buyer records stay organization-scoped; only permitted roles mutate | Passed (route render and role reads only; CRUD/search/filter/export not tested) | QA-BUYER-002; role API run |
| Team: list/detail, add, edit permission, reset password, remove/deactivate, export | Manage | Denied | Denied | Employee/admin quota and fake email | Current UI/API expose Admin and Staff only; Team pages are denied for Staff/Viewer; whether Viewer should be assignable is unresolved | Passed (assignment restriction and denied access verified; Viewer intent unresolved) | QA-BUYER-001; buyer-role-permissions run |
| Budgetary: list/detail, create/edit/delete, transactions, summary, filters/export | Create/edit/delete | Create/edit; delete denied | Read-only expected | `budget` | Budget and transaction data persist and stay tenant-scoped | Passed (route and role API checks only; CRUD/transactions/export not tested) | QA-BUYER-002; buyer-role-permissions run |
| Purchase Orders: list/detail, create, submit, approve, reject, issue, cancel/amend, documents, export | Full permitted lifecycle | Submit/view; approval/issue restriction to verify | Read-only expected | `purchaseOrders`; RFQ/award/vendor state | PO status, totals, documents, and vendor visibility remain consistent | Passed (create through vendor acknowledgement; other actions remain open) | QA-BUYER-003; procurement-ui Playwright run |
| Reports: filters, charts, export/download | Read/export expectation to verify | Read/export expectation to verify | Read-only | `advancedAnalytics` | Results are scoped to the buyer organization and date/filter inputs | Passed (route and Staff/Viewer read API only; filters/export not tested) | QA-BUYER-002; buyer-role-permissions run |
| Iravya buyer service request: create/edit/submit and company approval | Test actual rules | Test actual rules | Read-only expected | Iravya subscription/tier/catalog and request state | Buyer request and approval transitions persist and respect role permissions | Not tested | - |
| Iravya vendor offers and buyer selection: tier pricing, vendor-specific POs, PDF tax/amount content | Admin buyer flow covered | Not isolated by role | Not isolated by role | Approved synthetic Iravya request, vendor catalog, PO state | Displayed offer terms, selected tier, vendor-specific POs, and exported PDF content agree with persisted values | Passed (synthetic Admin buyer offer/PO slice; no Staff/Viewer coverage) | QA-BUYER-005; `phase44-2026-12-25T10-13-54.726Z/iravya-procurement-po`, 6 passed |
| Iravya PO delivery tracking and service request completion | Buyer delivery and platform completion covered | Not tested | Read-only expected | Issued synthetic Iravya POs | Delivery and request completion states update consistently | Passed (synthetic Admin buyer + Platform Admin path; Staff/Viewer not covered) | QA-BUYER-006; `phase44-2026-12-25T10-19-31.710Z/iravya-mixed-award`, 3 passed |
| Audit: organization log, RFQ-scoped log, export | Organization log/export | RFQ-scoped read; organization log denied | Denied | `auditLogs` | Backend role and feature gates apply to direct API calls | Passed (Admin route and Staff/Viewer API denial; data/filter/export not tested) | QA-BUYER-002; buyer-role-permissions run |
| Settings: organization profile, departments/categories, approval policy, MFA policy | Manage permitted settings | Read/update access to verify | Read-only expected | Organization config / MFA policy | UI and API allow only the permissions implemented for each setting | Passed (PO self-approval setting only; broader settings untested) | QA-BUYER-004; 3 focused browser tests passed |
| Billing: subscription, history, invoices, plan changes, settings | Read; admin-only changes to verify | Read-only / denied mutations to verify | Read-only / denied mutations to verify | Subscription and explicit provider/test policy | No real payment; sandbox/mock only; organization scope enforced | Passed (route and synthetic trial view only; subscription/invoice changes not tested) | QA-BUYER-002 and QA-BUYER-004 |
| Help: guide, links, support/contact actions | Read | Read | Read | None identified | Links render and do not expose internal data | Passed (route/render only; link behavior not tested) | QA-BUYER-002 |
| Hidden/API-only buyer actions: reset-password, scoped audit, RFQ export, budget transactions, PO document/download endpoints | Verify each endpoint | Verify permitted subset | Verify denial/read-only subset | Per owning module | Direct API results match UI permission rules and tenant ownership | Not tested | — |
| Role API matrix: Staff/Viewer reads and prohibited Team, Audit, RFQ-award, legacy-PO, organization-settings, budget, and Iravya mutations | Admin checks include Team create | Read allowed; admin-only actions denied | Read allowed; all write attempts denied | Business plan synthetic organization; invalid bodies used for allowed-route validation only | Allowed reads respond successfully; Staff write routes reach validation; Viewer mutations and Admin-only routes return 403 | Passed | `phase44-2026-12-25T09-37-44.906Z` Playwright group; 2 passed, 0 failed; UI assertions and API statuses |
| Tenant isolation: RFQ ownership, private quotation access, PO vendor assignment | Buyer can manage own organization | Staff PO creation denied | Viewer tenant boundary not tested | Synthetic second buyer organization and unrelated vendor | Ownership/status cannot be mass-assigned; foreign buyer and unassigned vendor cannot read/write/quote; only assigned vendor can acknowledge PO | Passed (RFQ/quotation/PO boundary slice) | QA-BUYER-003; procurement-ui and procurement runs |
| Authenticated route render smoke (buyer/vendor/platform route groups) | Buyer routes | Buyer routes | Not yet isolated by role | Synthetic route IDs; local browser/API | Route loads, meaningful content renders, no uncaught page errors or 5xx responses | Passed | QA-BUYER-002; 8 Playwright tests, 58 route patterns |
| RFQ-to-PO browser workflow: draft, publish, quotation, evaluation/award, PO approval/issue, vendor acknowledgement | Admin | Staff approval/view checks included | Not covered | Synthetic RFQ/vendor and local fake email/provider | RFQ and PO status transitions persist through acknowledgement | Passed | QA-BUYER-003; `phase44-2026-12-25T09-44-55.393Z/procurement-ui`, 1 passed |
| Post-acknowledgement vendor list and unrelated-vendor access denial; full Playwright completion | Admin/Staff checks completed earlier in flow | Read/approval restriction was asserted earlier | Not covered | Second synthetic vendor | Issued PO is visible only to its assigned vendor; browser/API test exits cleanly | Passed | QA-BUYER-003; unrelated vendor detail API returned 403/404 and did not show acknowledgement action |

## Test accounts and data

No credentials or tokens are recorded in this report. The browser harness creates disposable synthetic buyer, vendor, and platform fixtures and captures email locally. A synthetic Staff and a synthetic Viewer are created only inside the disposable test database. The Viewer fixture is inserted directly by the test harness because the current Team UI/API does not offer that permission; no real invitation is sent.

## Findings

### QA-BUYER-001 - Viewer support is inconsistent across current code and migration history

- **Classification:** Possible defect requiring a business decision; current UI/API behavior reproduced.
- **Severity:** High if Viewer is a supported current buyer role; otherwise the remaining Viewer enum, authorization, and navigation branches are stale implementation.
- **Evidence:** `BuyerPermission` includes `VIEWER`; backend authorization and buyer nav have Viewer branches; Team labels/options and create/update DTOs omit Viewer. Migration `20260616130000_deactivate_viewer_buyers` promotes every Viewer row to Staff and deactivates two legacy demo Viewer accounts. In a fresh disposable database, the Admin Team form showed only Admin and Procurement Officer, `POST /api/v1/auth/buyer-team` with `buyerPermission: VIEWER` returned 400, and the user was absent from the Team list.
- **Expected:** If Viewer remains supported, Admin can assign it and the account remains read-only. If Viewer is retired, current role branches and documentation should consistently say so.
- **Actual:** Team UI/API reject assigning Viewer, while backend/frontend still contain Viewer access rules. A test-only synthetic Viewer can authenticate: read endpoints returned 200, Team and organization Audit returned 403, prohibited mutations returned 403, and direct `/buyer/create-bid` displayed a no-permission message with no Create RFQ button.
- **Next check:** Confirm whether Viewer remains a supported buyer permission. Tenant isolation for Viewer is not yet exercised by the clean role group.

### QA-BUYER-002 - Authenticated route smoke passed

- **Classification:** Passed for route loading/rendering on the covered accounts; route actions and Viewer-specific route batches remain open.
- **Severity:** Not applicable.
- **Reproduction:** Run the guarded disposable browser runner with `BIDMI_PHASE31_ONLY_GROUP=authenticated-route-smoke` and Chrome channel.
- **Evidence:** `frontend/test-results/phase44-2026-12-25T09-49-48.209Z/authenticated-route-smoke/.last-run.json` records `status: passed`; the runner returned 8 passed, 0 failed, 0 skipped. The three Buyer batches checked 28 buyer route patterns, two Vendor batches checked 11, and the Platform Admin batch checked 19. Each route returned HTTP 200, rendered meaningful content/headings (or the documented missing vendor edit redirect), and the batch checks found no uncaught page errors or 5xx responses. Home dashboard search was also checked.
- **Expected:** Covered routes load meaningful content without uncaught browser exceptions or 5xx responses.
- **Actual:** All 8 route smoke tests passed. This is route coverage only; module CRUD, filters, downloads, and non-Admin buyer navigation are not covered by this group.
- **Next check:** Exercise each module's actions and repeat the relevant route permissions with Staff and Viewer.

### QA-BUYER-003 - RFQ-to-PO browser workflow passed

- **Classification:** Passed for the tested single-vendor happy path and access checks. No product defect found in this workflow.
- **Severity:** Not applicable.
- **Reproduction:** Run the guarded isolated runner with `BIDMI_PHASE31_ONLY_GROUP=procurement-ui` and the installed Chrome channel.
- **Evidence:** Fresh run `frontend/test-results/phase44-2026-12-25T09-44-55.393Z/procurement-ui/.last-run.json` records `status: passed`, with screenshots `buyer-rfq-published.png`, `vendor-quotation-submitted.png`, and `vendor-po-acknowledged.png`. Playwright returned 1 passed, 0 failed, 0 skipped. Browser steps/API reads verified one draft after a double-click submission, publication persisted across refresh, vendor quotation and required document submission, close/evaluate/award, PO creation, self-approval denial (403), Staff approval control denial, separate Admin approval, issue, vendor acknowledgement, and unrelated-vendor detail denial (403/404). A second fresh run `frontend/test-results/phase44-2026-12-25T09-56-35.302Z/procurement/.last-run.json` returned 5 passed, 0 failed, 0 skipped for missing-document validation, private RFQ/quotation access, buyer tenant ownership, staff PO denial, self-approval enabled path, separate PO issue/acknowledgement notification, and RFQ cancellation.
- **Expected:** RFQ and PO states progress correctly, approval roles are enforced, and only the assigned vendor can acknowledge the issued order.
- **Actual:** All assertions passed. Key API-read states were RFQ `DRAFT` → `OPEN` → evaluation/award → `CANCELLED` on a separate RFQ, and PO `DRAFT` → `PENDING_APPROVAL` → `APPROVED` → `ISSUED` → `ACKNOWLEDGED`. A second workflow verified missing buyer documents block publish, foreign ownership/status fields are ignored or rejected, foreign buyer RFQ/audit access is 404, unassigned vendor RFQ/quote access is 403/404, and Staff PO creation is 403.
- **Next check:** Test rejection/reopen, negotiation and revised offers, multiple vendors, and downstream budget/report/audit effects.

### QA-BUYER-004 - PO self-approval setting browser checks passed

- **Classification:** Passed for the PO self-approval settings slice; other organization settings remain untested.
- **Severity:** Not applicable.
- **Evidence:** Fresh disposable Chrome run `phase44-2026-12-25T09-41-01.018Z` for this group returned 3 passed, 0 failed, 0 skipped. `PATCH /api/v1/bid/options/po-branding` returned 200 when enabling and disabling `allowAdminSelfApproval`; the value survived refresh and a fresh login. At 375 px viewport width, document scroll width was 375 px. The synthetic Basic trial admin could configure the setting and still saw trial-active, trial end, and no-payment-required states. Screenshots are under `frontend/test-results/po-self-approval/`.
- **Expected:** The setting persists through refresh and a fresh login, mobile layout has no horizontal overflow, and test-only trial access remains active.
- **Actual:** All assertions passed. This does not cover other settings pages or Staff/Viewer permissions for settings.
- **Next check:** Test organization profile, departments/categories, MFA policy, and direct Staff/Viewer access to each settings endpoint.

### QA-BUYER-005 - Iravya offer and PO workflow passed for the tested slice

- **Classification:** Passed for synthetic vendor offer management, buyer offer selection, vendor-specific PO creation, and PDF content assertions. Buyer request creation, submission, company approval, delivery closure, and Staff/Viewer coverage remain open.
- **Severity:** Not applicable; no product defect was found in the covered slice.
- **Evidence:** Fresh Chrome run `frontend/test-results/phase44-2026-12-25T10-13-54.726Z/iravya-procurement-po/.last-run.json` returned 6 passed, 0 failed, 0 skipped. Tests checked Iravya Vendor management and assigned-name visibility, stale concurrent offer-save rejection, buyer offer selection and idempotency, independent tier vendor/pricing persistence across refresh, matching vendor-specific POs, and the exported PDF's vendor/item/tax labels and amounts.
- **Test environment note:** The first attempt stopped two PDF assertions at missing `pdftotext` (`spawnSync pdftotext ENOENT`). The machine has no Poppler executable. A test-only PDFKit stream reader was added and validated against the generated PDFs; the complete group was rerun successfully. No application business logic was changed.
- **Expected:** Iravya offer pricing, buyer selection, resulting PO vendor/price/tax data, and generated PDF text agree.
- **Actual:** All 6 assertions passed in the clean rerun. The approved request and offers were synthetic; request creation/submission and organization approval were not part of this run.
- **Next check:** Run the dependent three-vendor delivery and service-request completion case, then test buyer request creation/submission and approval separately.

### QA-BUYER-006 - Iravya multi-vendor delivery and request completion passed

- **Classification:** Passed for the synthetic three-vendor delivery-completion path; no product defect found in the tested flow.
- **Severity:** Not applicable.
- **Evidence:** Fresh Chrome run `frontend/test-results/phase44-2026-12-25T10-19-31.710Z/iravya-mixed-award/.last-run.json` returned 3 passed, 0 failed, 0 skipped. The dependency sequence persisted L1/L2/L3 offers, selected L3 to create three vendor-specific POs with verified prices and zero Procurement GST, then used the buyer UI to mark each PO delivered and the Platform Admin UI to set the request `IN_PROGRESS` then `COMPLETED`.
- **Expected:** Each vendor PO can be marked delivered, and the service request can move to completed after the delivery workflow.
- **Actual:** All assertions passed; the final API read reported `COMPLETED`.
- **Log note:** Vite emitted one `/socket.io` WebSocket proxy `ECONNRESET` while this browser run was closing. The Playwright group passed and recorded no failed assertion; this is retained as an environment log event, not classified as a product defect.
- **Next check:** Exercise the buyer-created service request, submission, and company approval path; repeat relevant actions as Staff and Viewer.

## Progress log

### 2026-12-25 — Inspection and environment planning

- Confirmed current worktree/commit and read applicable repository guidance; no additional `AGENTS.md` files were present in the checked repo paths.
- Read current route declarations, buyer role/permission definitions, tenancy notes, prior QA inventory, and procurement flow history.
- The fresh persistent UI runner applied all 150 migrations, seeded synthetic fixtures, and passed its guarded MFA/bootstrap browser phase (10 passed, 1 skipped), then stopped before interactive module testing because its test-only setup rejected an already present synthetic BASIC/MONTH display price. The harness shut down and cleaned its owned test database. This is a test-environment blocker, not evidence of a product failure.
- Prior E2E/build results are not counted as buyer-module coverage for this report. The comprehensive buyer module/role browser pass is still pending.

### 2026-12-25 — Current route and permission inventory

- Confirmed current buyer API route families for RFQs, vendors, budgets, purchase orders, reports, Iravya Procurement, audit, team, billing, and profile/settings.
- Confirmed hidden buyer API actions include RFQ exports and document requirements, vendor bulk template/import and login invite/reactivation, RFQ scoped audit, budget transactions/summary, PO PDF/budget preview/documents, and invoice download.
- Confirmed the seeded guarded browser fixtures include Buyer Admin and Buyer Staff; Viewer still requires a test-only fixture because Team create/update validation rejects it.
- The persistent fixture-preparation conflict is recorded as a blocked harness path. No application code was changed and no existing/shared database was touched.
- The authenticated route smoke group also failed to return a result after more than four minutes; it was interrupted. This is recorded as a blocked harness run, not as an application failure. Focused module workflow tests will continue independently.
- The full RFQ-to-PO UI workflow did not return a test summary after more than seven minutes. Three synthetic screenshots and a read-only query against its isolated DB verify the core state progression through `CONTRACTING` / `ACKNOWLEDGED`; the remaining post-acknowledgement access assertions remain blocked.
- An initial PO self-approval settings group produced desktop, mobile, and Basic-trial screenshots but was interrupted before a Playwright summary. The later clean run below completed all three settings tests.
- Added a test-only synthetic Viewer account to the isolated fixture and a Playwright role matrix for Admin Viewer assignment, Staff/Viewer read paths, blocked mutations, Team/Audit access, and direct URL behavior. No application business logic was changed.
- The first role-matrix run exposed test-script issues (Ant Design options lack Playwright's `option` role, and buyer module API URLs are mounted under `/bid`). After correcting those, the next run showed the Viewer Create Bid route displays an explicit no-permission state instead of redirecting; the assertion now checks that visible state. These test corrections are not product defects.
- The first fresh role run lacked a local Playwright browser; the installed Chrome executable passed a minimal launch check. A later run exposed that the test harness's 45-second API readiness window was too short for cold Windows startup and that Playwright-managed Vite shutdown could hang. The harness now allows 120 seconds for isolated API readiness and owns Vite for focused groups. These are test-only changes.
- The latest clean `buyer-role-permissions` run used a fresh disposable PostgreSQL cluster, synthetic accounts, fake email capture, and Chrome (`phase44-2026-12-25T09-37-44.906Z`). Both browser tests passed: Admin Team UI/API Viewer assignment rejection, and Staff/Viewer read access, prohibited actions, Team/Audit denial, and Viewer Create Bid UI denial. The run returned `PHASE31_PLAYWRIGHT_TOTALS {"passed":2,"failed":0,"skipped":0}` and stopped its database cleanly.
- Viewer-role result details: Team and organization Audit GET returned 403 for Staff and Viewer; buyer RFQ/vendor/budget/PO/report GET endpoints returned 200; Staff write routes reached validation (400); Viewer write attempts and admin-only Staff/Viewer actions returned 403; direct Viewer Create Bid showed the no-permission state. No uncaught page errors or 5xx responses were observed.
- The focused `po-self-approval-settings` run used a separate fresh disposable database and Chrome; all 3 tests passed (0 failed, 0 skipped). It verified setting API saves in both directions, persistence through refresh and fresh login, no horizontal overflow at 375 px, and the synthetic Basic trial remaining active without payment.
- The focused `procurement-ui` run used a separate fresh disposable database, Chrome, and fake email capture. Its single UI workflow passed end to end, including RFQ draft uniqueness after double-click, publish/refresh, vendor quotation/documents, award, PO approval restrictions, separate approver, issue, vendor acknowledgement, and unrelated-vendor 403/404 denial. The runner returned 1 passed, 0 failed, 0 skipped.
- The focused `authenticated-route-smoke` run used a separate fresh disposable database, Chrome, and fake email capture. All 8 route smoke tests passed across 28 Buyer, 11 Vendor, and 19 Platform Admin route patterns; each route batch reported no uncaught browser exceptions or 5xx responses.
- The focused `procurement` group used a separate fresh disposable database and Chrome. All 5 serial tests passed: private RFQ/quotation/evaluation/award, Admin self-approval under enabled policy and PO issue, vendor acknowledgement plus synthetic notification capture, role/assignment/tenant denials, and a separate RFQ publish/cancel flow.
- The focused `iravya-procurement-po` group used another fresh disposable database and synthetic Iravya fixtures. After replacing its unavailable `pdftotext` dependency with a test-only PDFKit stream reader, all 6 Chrome tests passed (0 failed, 0 skipped), including vendor offer management, buyer selection, pricing persistence, vendor-specific PO creation, and PDF text assertions. The first attempt's two missing-tool failures are superseded by this successful rerun.
- The focused `iravya-mixed-award` group used a separate fresh database and ran 3 serial tests; all passed. It verified persisted L1/L2/L3 offers, L3 selection and three vendor-specific POs, and the buyer delivery plus platform request-completion states. Vite logged one `/socket.io` WebSocket proxy `ECONNRESET` while the browser was closing; no Playwright assertion failed.

## Results summary

Current unique focused Playwright scenarios: **26 passed, 0 failed, 0 blocked, 0 skipped** (2 role tests, 3 PO self-approval/settings tests, 1 RFQ-to-PO UI workflow, 8 route smoke tests, 5 procurement workflow tests, 6 Iravya offer/PO tests, and 1 Iravya delivery-completion test; 2 dependency tests were rerun in a second stateful group). Route/render status is a partial pass where deeper actions remain untested. Buyer request creation/submission/approval and Staff/Viewer Iravya coverage are still open. Most buyer CRUD actions, filters, exports, subscription changes, negotiation/revised offers, Staff/Viewer module workflows, Viewer cross-tenant checks, and broader module isolation remain untested. No production-readiness conclusion is made while testing is in progress.

## Scope update — 2026-12-25

The current phase covers Procurement Admin, Procurement Staff and the Vendor actions needed for buyer workflows. Viewer, billing, subscription and payment testing are excluded. Historical results above remain as originally recorded and must not be interpreted as new results for this revised scope. A high-limit disposable fixture is needed to complete the interrupted Team promotion workflow. No new browser results have been recorded in this scope update.

### 2026-12-25 — Team lifecycle continuation

- Chrome, disposable loopback PostgreSQL and synthetic buyer accounts. The focused Team fixture sets the synthetic organization to ten Admins and twenty Staff; outbound network and real payments remain disabled and invitations are captured by local SMTP.
- Browser actions observed in an incomplete run: required field validation, cancel draft, successful synthetic invitation (201), duplicate rejection (409), Excel download with XLSX signature, team detail and Admin promotion (200). These are partial observations, not a completed lifecycle pass; export content beyond the file signature has not been checked.
- First attempt returned 503 because the newly named test group did not start the local SMTP capture. The user record was inserted before the mail failure. This is a possible partial-success issue requiring reproduction and business review, not a confirmed defect. The test harness was corrected.
- Second attempt reached promotion but the intended fixture limits were not passed to the fixture process. The test harness was corrected. The next attempt promoted successfully but stopped on an ambiguous Playwright text locator; the test locator was corrected. Removal, resend and role demotion remain pending a completed run.
- Evidence: `frontend/test-results/phase44-2026-12-25T11-30-41.593Z/buyer-team-lifecycle/` and `frontend/test-results/phase44-2026-12-25T11-33-50.558Z/buyer-team-lifecycle/`. Test setup and locator failures are not classified as product defects.
- Further Team runs verified promotion to Admin and demotion back to Procurement Officer returned HTTP 200; the role change and edited name remained visible after refresh. The run then stopped because the test expected a button named Send Invite, while the UI displayed Resend Invite. The test locator was corrected. The complete lifecycle remains unverified pending rerun. Evidence: `frontend/test-results/phase44-2026-12-25T11-40-10.341Z/buyer-team-lifecycle/`.
- Clean rerun `frontend/test-results/phase44-2026-12-25T11-43-39.749Z/buyer-team-lifecycle/` completed: **1 passed, 0 failed, 0 skipped**. Admin validated required fields and canceled an unsaved draft, invited a synthetic Staff member, rejected a duplicate, downloaded an XLSX file (signature and size checked), viewed and edited the member, promoted to Admin, refreshed, demoted to Procurement Officer, resent the invitation, canceled removal, removed the member, and checked the repeated deletion response. The local SMTP capture received two messages. The runner stopped its disposable database. Other Team actions and full spreadsheet content remain untested.
- Clean-scope rerun `frontend/test-results/phase44-2026-12-25T11-50-52.330Z/procurement/` did not complete. First serial test `synthetic Buyer and Vendor complete private RFQ to quotation, evaluation, and awarded L1` hit its 150-second timeout after reaching the Buyer quotation comparison page; four dependent PO/tenant/cancel tests did not run. Failure evidence: `.last-run.json` status `failed`; `error-context.md` shows the submitted quote and comparison table. This conflicts with the earlier clean 5-test pass at `phase44-2026-12-25T09-56-35.302Z`, so classify as a flaky or environment-sensitive rerun pending trace investigation, not as a newly confirmed product defect. No files or application business logic were changed by this run.

### 2026-12-25 — Procurement timeout investigation

The earlier 150-second timeout left a screenshot and page snapshot showing a submitted quotation on the buyer comparison page; no usable trace was retained, so its precise cause remains unknown. A new isolated Chrome run with the first scenario timeout increased to 300 seconds passed all five serial procurement tests in 1.3 minutes, with the first completing in 28.7 seconds: `frontend/test-results/phase44-2026-12-25T12-05-09.375Z/procurement/`. It covered private RFQ/quotation/evaluation/award, PO approval and issue, vendor acknowledgement and notification, selected role/tenant denials, and a separate RFQ cancellation. This is a rerun of five previously counted scenarios, not five new unique passes. The prior timeout remains an intermittent unresolved test run, not a confirmed product defect. A longer timeout alone does not establish the root cause.

### 2026-12-25 — Admin budget lifecycle

Focused Chrome Playwright run `frontend/test-results/phase44-2026-12-25T12-13-54.448Z/buyer-budget-lifecycle/`: **1 passed, 0 failed, 0 skipped** against a disposable synthetic organization. The browser checked required amount validation, created a year budget, refreshed the list, edited an amount, checked it in the API response, removed the budget, and refreshed and checked its removal in the API. This covers a basic Admin budget lifecycle; monthly budget breakdown, transactions, filters, Staff permissions, tenant isolation, and DB-level checks remain open. No uncaught page errors were recorded. Test source: `frontend/e2e/buyer-budget-lifecycle.spec.js`.

### 2026-12-25 — Admin vendor directory creation and edit

Focused Chrome run `frontend/test-results/phase44-2026-12-25T12-20-39.331Z/buyer-vendor-lifecycle/`: **1 passed, 0 failed, 0 skipped**. The synthetic Admin checked required Trading Name validation, created a synthetic vendor, refreshed its directory row, edited the contact, and refreshed and viewed the updated contact in the vendor detail. HTTP create and update succeeded. No real invitations were sent. This is a limited lifecycle; duplicate handling, deactivation, imports/exports, Staff, tenant isolation and direct database checks remain open. Two earlier attempts stopped on ambiguous/missing Playwright selectors; those were test issues. Vite logged a WebSocket ECONNRESET during shutdown; its significance is unresolved.

### 2026-12-25 — Staff budget and Team access

Chrome `frontend/test-results/phase44-2026-12-25T12-22-56.400Z/buyer-budget-lifecycle/`: **2 passed** (one is a repeat of the Admin budget scenario, one new Staff scenario). Staff created a budget in the UI; the amount appeared in the API after refresh; no Remove button was visible; direct DELETE against a nonexistent test UUID returned 403; direct navigation to Team redirected to Home. The DELETE check proves the route rejects this Staff request, but does not separately test a real budget ID. Staff editing, other-user ownership and cross-tenant behavior remain open.

### 2026-12-25 — Budget activity in Audit

Chrome `frontend/test-results/phase44-2026-12-25T12-26-14.039Z/buyer-budget-audit/`: **1 passed, 0 failed, 0 skipped**. After creating a synthetic budget through the Admin UI, the Audit UI action filter showed a `Budget.Created` row with the synthetic Admin actor; the row remained visible after refresh and reapplying the filter. This is a focused UI audit check; organization isolation, full event fields, exports and audit coverage of other workflows remain open.

### 2026-12-25 — Admin report CSV

Chrome `frontend/test-results/phase44-2026-12-25T12-31-04.843Z/buyer-reports-export/`: **1 passed, 0 failed, 0 skipped**. The Admin report rendered, the report API returned 200, and the downloaded executive CSV contained its header and the API total RFQ count for the empty synthetic fixture. Refresh rendered the report again. A previous attempt at `phase44-2026-12-25T12-28-36.227Z` clicked Export before loading settled and did not find the popover; the test was adjusted to wait for loading, and the rerun passed. The precise reason for the first interaction is unconfirmed, and no product defect is asserted. Nonzero data, date filters, other tabs, XLSX/PDF, and Staff report use remain open.
- Expanded Admin vendor lifecycle rerun `frontend/test-results/phase44-2026-12-25T12-33-36.888Z/buyer-vendor-lifecycle/`: **1 passed**. In addition to create/edit, it deactivated the synthetic supplier, confirmed it moved to Inactive, reactivated it and confirmed it returned to Directory after refresh. This replaces the earlier narrower test result rather than counting a second unique scenario. Vendor login after deactivation, Staff actions, imports and exports remain untested.

### 2026-12-25 — Vendor template and CSV import

Chrome `frontend/test-results/phase44-2026-12-25T12-36-24.342Z/buyer-vendor-import/`: **1 passed, 0 failed, 0 skipped**. Admin downloaded the XLSX template and ExcelJS verified Vendors and Instructions sheets, Trading Name, Legal Name and Email headers, and the documented example email. The test replaced identifying values with synthetic data, uploaded a CSV with two identical rows, and observed one created and one failed; the new vendor remained in Directory after refresh. CSV validation beyond this duplicate, XLSX upload, unsupported types and detailed duplicate reason remain open.

### 2026-12-25 - QA handoff checkpoint

The active scope remains Procurement Admin, Procurement Staff, and the Vendor actions needed for buyer workflows. Viewer and all billing/subscription/payment workflows are excluded. Do not use the older “26 passed” summary as the result for this revised scope: it is historical, includes out-of-scope coverage, and predates the focused results listed below. Reruns are not additional unique scenarios.

- New focused browser scenarios recorded since the scope update: **7 passed** — Team Admin lifecycle (1), Admin and Staff budget lifecycle (2), budget creation visible in Audit (1), Admin report CSV consistency (1), Admin vendor lifecycle including deactivate/reactivate (1), and vendor template/duplicate CSV import (1).
- Procurement was rerun in a clean disposable Chrome environment: **5 passed**, all previously covered scenarios. Count this as confirmation, not five additional unique passes. The earlier timeout remains an unresolved intermittent test-run issue.
- The latest attempt to start `buyer-iravya-request` built and seeded a fresh disposable local database, then was stopped before Playwright began. It has **no scenario result** and must be counted as **Not tested**. There is no application defect result from that interrupted attempt. Its temporary database directory and processes were cleaned up.
- These results are partial module workflows, not full coverage. Still open are the submitted Iravya request and approval workflow, remaining buyer/vendor actions and role boundaries, broader filters and exports, data-backed reports, budget transactions, database-level verification for more changes, and visual/mobile/keyboard checks. The complete module matrix and final aggregate counts need reconciliation after remaining scenarios are run.

#### Resume from this checkpoint

Run focused groups one at a time. Each invocation creates a new disposable loopback database with synthetic data; it does not resume the previous database state. Start with the untested Iravya request scenario:

```powershell
Set-Location C:\DEV\Bidmi
$env:BIDMI_PHASE31_ONLY_GROUP = 'buyer-iravya-request'
$env:PLAYWRIGHT_CHANNEL = 'chrome'
node backend/test/run-phase31-authenticated-browser.mjs
```

Review the new timestamped evidence under `frontend/test-results/phase44-*/buyer-iravya-request/`. Record a pass only if the browser assertions and API/state checks complete. If setup fails before Playwright starts, record it as a setup blocker, fix the test harness only, and rerun. Then continue through the untested in-scope modules using the focused group names in `backend/test/run-phase31-authenticated-browser.mjs`; do not launch the unfiltered suite because it includes groups outside this phase. Keep adding results here and distinguish new scenarios from repeat runs.

The test runner, focused Playwright specs, fixtures, and this report are the working state to continue from. No product business-logic fix was made. A realistic estimate for the remaining scoped work is **several hours (roughly 3–5 hours)**, depending on route prerequisites and investigation of failures; the current evidence is not sufficient for a release recommendation.
