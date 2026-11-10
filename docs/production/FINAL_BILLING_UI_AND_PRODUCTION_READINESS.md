# BID MI Billing UI and Production Readiness

Date: 2026-10-29  
Scope: local source/UI review and isolated synthetic test execution only. No production, `bidmi_dev`, Razorpay, SMTP, or shared customer data was modified.

## Decision

| Gate | Verdict | Evidence |
|---|---|---|
| Local billing UI regression | **PASS WITH GATED FEATURES** | Authenticated billing UI run passed; review-only plan-change request API and persisted invoice history passed disposable PostgreSQL integration tests; frontend lint/build pass. |
| Local billing product completeness | **NO-GO** | Manual recovery, payment-method update, plan-change provider execution, downloadable invoice documents, trial enrollment and cancellation undo remain unavailable. |
| Razorpay Test Mode | **NOT VERIFIED / NOT READY** | Commercial approvals, four Test Mode Plan IDs and one authorized external Test Mode subscription test remain outstanding. Synthetic provider tests are not provider verification. |
| Production | **NO-GO** | External payment, operational, policy, migration, SMTP-rotation, and release-evidence gates are incomplete. |

## Billing action inventory

| Action | Current behavior | UI/API evidence and limit |
|---|---|---|
| Choose plan / checkout | Implemented, server-gated | Public plan selection leads to Buyer Billing (or login return path). Checkout requires Buyer `PROCUREMENT_ADMIN`, approved configured price/provider policy, and no current subscription. The UI reviews terms before calling checkout; provider checkout response is signature-verified. No real provider checkout was run. |
| Start trial | Not available | UI states trial enrollment is not enabled. No customer trial-enrollment action is exposed. Do not enroll without approved trial policy. |
| Upgrade / downgrade | Customer request and authorized review workflow implemented; provider execution gated | Buyer Admin can submit and withdraw a request; an authenticated Platform Super Admin can approve-for-review or reject with a required reason. Backend locks the request and subscription, validates current active subscription, unchanged source price, approved target price and its effective window, then persists a decision and tenant-linked audit record. Requests are idempotent and only one REQUESTED/APPROVED/PROCESSING request can exist per organization. Approval does not change the provider subscription, local plan, payment, or entitlements. The Razorpay adapter has no plan-change operation; customer authorization, payment-method eligibility and provider reconciliation are therefore still required before execution. |
| Renewal | Provider-managed only | Renewal state/payment is processed from verified provider lifecycle events. No manual renewal button or endpoint is available. |
| Retry payment / recovery | Not available manually | `PAST_DUE` messaging now says automatic/manual retries are unavailable in this portal and points to support. Recovery must follow approved renewal policy and verified payment. |
| Update payment method | Not available | No customer payment-method update route or UI action exists. |
| Cancel subscription | Implemented, provider-confirmed and policy-gated | Eligible managed subscriptions expose “Review cancellation options”; confirmation calls the authenticated cancellation route. UI refreshes persisted state after result. It is not enabled unless server preview says allowed and provider confirms. |
| Undo scheduled cancellation | Not available | No undo route or control exists. |
| Current plan / status / period | Implemented | Buyer Billing reads organization plan, subscription status, interval and period through authorized billing APIs. |
| Payment / subscription history | Implemented as persisted tables | Buyer billing administrator can list payment transactions and subscription transitions. Staff cannot read these endpoints. |
| Payment details | Partial | Tenant-scoped payment history shows date, amount, persisted provider-verified status and provider payment reference when one exists. A detailed payment-record view is not implemented. |
| Invoice history / download | History implemented; download gated | Buyer Admin can list persisted invoice records scoped to the organization, including actual status and totals. The disposable PostgreSQL test verified one tenant sees its invoice and another sees none. The current invoice model has no authorized document reference, so UI explicitly shows that no invoice file is available and exposes no fabricated download. |
| Manage Billing / settings | Partial | Buyer organization administrators access `/buyer/billing`; organization profile/billing contact settings are in Buyer Settings. Dedicated billing profile/tax edit and payment method management are not available. |
| Contact Sales | Implemented as enquiry only | Public Enterprise enquiry form posts a bounded idempotent inquiry. It explicitly does not create a subscription or grant access. Contract, quote, invoice and custom entitlement flows are absent. |
| Platform billing controls | Readiness/oversight and plan-request review implemented | Platform billing has a plan-change review queue and role-protected decision API. Policy/target-price checks run before approval; reasons are audited. This is review only and cannot change provider state or entitlements. Pricing tools create/submit drafts; they do not approve prices or create provider plans. Test reconciliation remains readiness-gated and bounded/read-audited. |

## Role and tenant access

| Role | Verified/current access |
|---|---|
| Buyer billing administrator (`PROCUREMENT_ADMIN`) | Buyer Billing page, subscription/payment history, checkout/cancellation actions subject to backend policy and provider readiness. |
| Buyer staff / viewer | Plan and usage review only. Billing subscription/payment/checkout APIs require admin permission; synthetic Playwright regression verified staff receives 403 and foreign checkout-operation lookup receives 404. |
| Vendor | No Buyer Billing UI. Billing router requires authenticated Buyer role; the route boundary rejects non-Buyer actors. |
| Iravya Vendor | Same Buyer-only Core billing boundary; Procurement legacy subscription remains separately authorized. |
| Organization Admin | Implemented as Buyer `PROCUREMENT_ADMIN` for this billing module; organization scope comes from the authenticated actor, not client-supplied organization IDs. |
| Platform Admin | Separate MFA-protected Platform Billing page for readiness and operations. It does not expose customer checkout or force-entitlement controls. Authenticated platform billing page was exercised in the guarded browser suite. |
| Enterprise customer | Public Contact Sales inquiry only; it creates no subscription and grants no access. |

Tenant-scoped APIs derive organization identity from the authenticated request. Existing tests cover buyer staff denial and foreign checkout-operation denial. This run did not exhaustively test every billing route against every role.

## Code changes in this phase

- `frontend/src/views/Buyer/Billing/index.jsx`
  - Corrected `PAST_DUE` recovery text so administrators are not told to ask another administrator; it explains that manual/automatic retries are unavailable and provider verification governs recovery.
  - Added a persisted request-for-review action, confirmation/loading/error states and an organization-scoped pending-request display. The UI states that requests do not update provider billing or entitlements.
  - Added tenant-scoped invoice history and clear no-document-available state.
  - Updated renewal/recovery limits so the UI does not imply unavailable manual actions.
- `backend/prisma/schema.prisma`, `backend/prisma/migrations/20261029120000_customer_plan_change_requests/migration.sql`
  - Added an additive request table, tenant/subscription/price foreign keys, idempotency uniqueness and one-open-request-per-organization partial index.
- Billing controller/routes, customer billing repository/service, plan-change planner, and their integration/domain tests
  - Added authorized request persistence and pending-request retrieval; approved destination price, active subscription, effective price window and policy match are enforced. No provider API or entitlement mutation is executed.
  - Added organization-scoped invoice listing; invoice response contains no document URL and marks document unavailable.
- `frontend/e2e/billing-management.spec.js`
  - Updated billing action checks for review-only requests and invoice history; provider calls remain absent.

No commercial-policy approvals, provider operations, subscription status, payment, organization plan or entitlement were changed by the new request workflow.

## Verification evidence

| Check | Result | Exit |
|---|---:|---:|
| Focused plan-change request integration | 1 passed, 0 failed, 0 skipped; all 87 migrations applied | 0 |
| Focused customer billing/invoice integration | 1 passed, 0 failed, 0 skipped; tenant isolation and no-document state verified | 0 |
| Full disposable PostgreSQL backend suite | 240 passed, 0 failed, 0 skipped; all 87 migrations applied to disposable DB | 0 |
| Backend TypeScript | Passed (`npm run typecheck`) | 0 |
| Backend production build | Passed (`npm run build:production`) | 0 |
| Prisma validation | Passed (`npx prisma validate`) | 0 |
| Migration safety | 3 passed, 0 failed, 0 skipped | 0 |
| Isolation policy | 5 passed, 0 failed, 0 skipped | 0 |
| Release-gate policy | 6 passed, 0 failed, 0 skipped | 0 |
| Frontend lint | Passed (`npm run lint`) | 0 |
| Frontend production build | Passed (`npm run build:prod`; existing Vite `__dirname` warning only) | 0 |
| Authenticated Phase 31 Playwright groups | 39 passed, 0 failed, 1 skipped | 0 |
| Production-bundle-only Playwright case | 1 passed, 0 failed, 0 skipped | 0 |
| Frontend TypeScript | Not configured: no `frontend/tsconfig.json` and no typecheck script | N/A |

The grouped browser skip was `secure generic login forms require tenant context and tenant links carry it`, which explicitly requires a production-mode frontend bundle. It passed separately against the built bundle. Across grouped and separate runs there were 40 passed executions, 0 failures and 1 grouped skip (the skipped case passed in the separate production-bundle run). Disposable PostgreSQL reported `server stopped`; the temporary Phase 31 fixture directory was removed. The full backend run also ended with `server stopped`; both focused integration runners exited 0 and reported clean server shutdown.

### Commands executed for final verification

- `npm test -- --file src/modules/billing/integration/plan-change-request.integration.test.mts` — exit 0; 1 passed.
- `npm test -- --file src/modules/billing/integration/phase3b-customer-portal.test.mts` — exit 0; 1 passed.
- `npm test` — exit 0; 240 passed, 0 failed, 0 skipped.
- `npm run typecheck`, `npm run build:production`, `npx prisma validate`, `npm run test:migrations:safety-audit`, `npm run test:isolation-policy`, and `npm run test:release-gate` — all exit 0.
- `npm run lint` and `npm run build:prod` — both exit 0.
- `node test/run-phase31-authenticated-browser.mjs` — exit 0; 39 passed, 0 failed, 1 skipped.
- `node e2e/run-phase31-production-bundle.mjs` — exit 0; 1 passed.

The operator-evidence command `npm run release:check` was not run because no approved environment-evidence JSON was supplied. Release-gate policy tests validate that the gate fails closed when evidence is absent; they are not a substitute for an approved release evidence file. Frontend TypeScript checking remains unconfigured (no TypeScript project/check script is present).

## Production blockers and operator approvals

1. Approve commercial prices, currency, billing intervals/cycles, GST/tax, trial, renewal/grace, cancellation/refund, plan-change/proration and feature/quota policy. Draft prices are not chargeable.
2. Create/approve and verify all four Razorpay Test Mode Plan IDs against those commercial terms.
3. Verify backend-only Test Mode credentials and webhook secret/rotation policy; confirm webhook endpoint routing/operational monitoring, then authorize one synthetic external Test Mode checkout and webhook test.
4. Approve a plan-change effective timing, proration treatment, over-quota handling and supported payment-method/provider eligibility before connecting customer requests to provider execution. Also resolve manual recovery, payment-method management, invoice issuance/document delivery, trial enrollment and cancellation undo.
5. Rotate the previously exposed SMTP credential before enabling real email; verify the outbox worker's production operation and monitoring.
6. Review the pending EmailOutbox migration and existing index drift for the target environment. This phase did not apply migrations to `bidmi_dev` or production.
7. Supply the operator-approved environment evidence JSON required by `npm run release:check`; that command was not evaluated in this run because no approved evidence file was supplied.
8. Complete production backup/restore, SSL/reverse proxy, health/monitoring, rollback and operational ownership evidence.

**Release decision: LOCAL NO-GO for complete billing-product readiness; PRODUCTION NO-GO.** Local UI/API tests pass, but they do not resolve missing commercial approvals or prove a real Razorpay Test Mode or production payment.

## Phase 34 implementation and verification (2026-10-29)

Phase 34 extends the durable plan-change request workflow with an authorized review queue rather than claiming unsupported provider changes. Platform approval is explicitly labelled **Approve for review**. It records only a review decision; it never invokes Razorpay or mutates subscription, payment, organization-plan, or entitlement state. The customer view shows the current request state, offers withdrawal only while `REQUESTED`, and reports the latest terminal result after the open request ends. Billing payment history includes the persisted provider payment reference when present. Invoice download remains disabled because there is no authorized invoice document path.

The plan-change review service checks that the request is still open, its source price still matches the subscription, the subscription remains `ACTIVE` without scheduled cancellation, the destination plan/price remains active and approved/effective, and the exact plan code, interval, amount, currency and provider Plan ID match the approved commercial policy. Eligibility dates are compared in PostgreSQL with `CURRENT_TIMESTAMP`, consistent with the request-creation query and PostgreSQL timestamp semantics. Approve/reject decisions are transactionally locked and idempotent; reasons are stored in the billing audit log. Repeated same decisions replay safely; incompatible terminal decisions conflict. A second review state does not permit a second open request.

### Phase 34 action matrix

| Capability | Phase 34 disposition | Evidence / remaining condition |
|---|---|---|
| Create plan-change request | **Implemented and locally tested** | Existing Buyer admin request flow retained; idempotency and one-open-request rule preserved. |
| Approve/reject plan-change request | **Implemented and locally tested (review-only)** | New Platform Admin queue and decision API; approval and rejection, same-decision replay, conflicting decision rejection, audit, and unchanged subscription/price/entitlements verified in disposable PostgreSQL. Buyer access to the queue returns 403. |
| Execute provider plan change | **Unsupported by current adapter / deferred** | `RazorpaySubscriptionProvider` exposes fetch, cancel and payment lookup operations, but no plan-update operation. No cancel-and-replace or new charge is initiated. Requires verified provider capability, approved proration/effective-date/over-quota policy, payment-method/customer authorization, and provider reconciliation. |
| Trial enrollment | **Blocked by commercial/provider decision** | Trial terms are not configured as approved for the runtime; current UI states enrollment is disabled. Existing synthetic trial tests do not establish customer eligibility. Payment authorization is required by the known test policy fixture. |
| Automatic renewal and billing date | **Implemented; provider-managed** | Current period/renewal date is persisted and shown; verified lifecycle webhooks update billing state. No manual renewal is presented. External renewal is unverified. |
| Failed payment / past-due guidance | **Implemented locally; provider recovery unavailable** | `PAST_DUE` and recorded payment status are shown. Retry, resume authorization, or payment-method update is not exposed because the provider adapter has no corresponding operation. |
| Cancellation | **Implemented and provider/policy gated** | Existing cancellation preview and confirmation flow remains; state changes only after provider confirmation. No external call was made in this phase. |
| Undo scheduled cancellation | **Unsupported by current adapter / deferred** | No cancellation-resume operation exists. Do not report a successful undo. |
| Payment history | **Implemented and locally tested** | Tenant-scoped verified status, amount, date and available provider reference are displayed. No provider call is performed by the history view. |
| Invoice history / download | **History implemented; document download deferred** | Real persisted records only. Download stays disabled until an authorized invoice document reference and download authorization path exist. |

### Phase 34 verification evidence

| Check | Result | Exit |
|---|---:|---:|
| Focused plan-change request/review PostgreSQL integration | 1 passed, 0 failed, 0 skipped; 88 migrations applied to a disposable database | 0 |
| Full isolated backend suite | 240 passed, 0 failed, 0 skipped; 88 migrations applied; disposable PostgreSQL stopped | 0 |
| Backend TypeScript | `npm run typecheck` passed | 0 |
| Backend production build | `npm run build:production` passed | 0 |
| Prisma validation | `npx prisma validate` passed | 0 |
| Migration safety audit | 3 passed, 0 failed, 0 skipped | 0 |
| Isolation policy | 5 passed, 0 failed, 0 skipped | 0 |
| Release-gate policy tests | 6 passed, 0 failed, 0 skipped | 0 |
| Frontend lint | `npm run lint` passed after final E2E test correction | 0 |
| Frontend production build | `npm run build:prod` passed; existing Vite `__dirname` warning only | 0 |
| Guarded authenticated Playwright groups | 40 passed, 0 failed, 1 grouped production-only skip | 0 |
| Separate production-bundle-only case | 1 passed, 0 failed, 0 skipped | 0 |

The only grouped Playwright skip was the production-mode generic-login/tenant-link case; it passed separately in the production-bundle run. Thus all 41 executed browser cases passed, with one duplicate skip in the grouped suite. The browser runner used synthetic accounts, fake email, loopback services and disposable PostgreSQL; it reported `server stopped` and removed its temporary fixture directory. No `bidmi_dev`, production, Razorpay or SMTP configuration was modified. The focused and full backend commands used the repository's fresh isolated runner and exited 0.

### Phase 34 files changed

- `backend/prisma/migrations/20261029130000_plan_change_review_lifecycle/migration.sql` — permits review/processing terminal states and extends the one-open-request predicate to include `APPROVED` and `PROCESSING`; rehearsed only against fresh disposable PostgreSQL.
- `backend/src/modules/billing/services/plan-change-review.mts` — transactional, policy-checked, idempotent review decision service; DB-clock effective-price evaluation; no provider call or entitlement mutation.
- `backend/src/modules/billing/platform/platform-billing.dto.mts`, `platform-billing.routes.mts`, `platform-billing.controller.mts`, and `platform-billing.repository.mts` — Platform Admin-only paginated queue, validated decision route, review errors and persisted request listing.
- `backend/src/modules/billing/integration/plan-change-request.integration.test.mts` — approval/rejection/replay/conflict/audit and unchanged subscription/plan assertions, including review-queue data.
- `backend/src/modules/billing/api/billing.dto.mts`, `api/routes.mts`, `api/controller.mts`, and `services/plan-change-request.mts` — correct request ID validation for withdrawal, open/latest state retrieval, and open-state prevention.
- `backend/src/modules/billing/repositories/customer-billing.repository.mts` — tenant-scoped provider payment reference returned only with the payment history row.
- `frontend/src/redux/api/platformApi.js`, `frontend/src/views/Platform/Billing/index.jsx`, and `frontend/src/views/Buyer/Billing/index.jsx` — admin review queue, confirmation/reason/error/loading states, accurate customer status display, and real provider reference rendering.
- `frontend/e2e/billing-management.spec.js` — admin queue visibility/authenticated API and Buyer 403 assertions; required normal page navigation before reading stored session state.
- `backend/test/migration-safety.test.mjs` — migration inventory count updated to 88.

### Phase 34 commands

- `npm test -- --file src/modules/billing/integration/plan-change-request.integration.test.mts` — exit 0; 1 passed.
- `npm test` — exit 0; 240 passed, 0 failed, 0 skipped.
- `npm run typecheck`, `npm run build:production`, `npx prisma validate`, `npm run test:migrations:safety-audit`, `npm run test:isolation-policy`, `npm run test:release-gate` — all exit 0.
- `npm run lint`, `npm run build:prod` — both exit 0.
- `node test/run-phase31-authenticated-browser.mjs` — exit 0; 40 passed, 0 failed, 1 skipped; temporary PostgreSQL stopped and temporary fixture directory removed.
- `node e2e/run-phase31-production-bundle.mjs` — exit 0; 1 passed.

Phase 34 does not change release verdicts: local UI/API regression is passing with gated features; complete billing product readiness remains NO-GO; Razorpay Test Mode remains unverified/not ready; production remains NO-GO. The operator evidence command `npm run release:check` remains unrun because approved environment evidence was not supplied.

## Phase 35 release blockers and operator preparation (2026-10-29)

### Phase 35 decision

No application behavior, shared database, provider configuration, SMTP, or production infrastructure was changed in this phase. Phase 35 adds the commercial approval sheet and gated Test Mode procedure. Local verification remains **PASS WITH GATED FEATURES**, customer billing-product completeness remains **NO-GO**, Razorpay external Test Mode remains **NOT VERIFIED / NOT READY**, and production remains **NO-GO**.

### Supported customer actions and explicit disposition

| Customer action | Current disposition | Code-backed boundary / next gate |
|---|---|---|
| Start subscription checkout | Implemented, but chargeable path gated | `CoreCheckoutService` requires a complete approved commercial policy, enabled entitlement bridge, approved Razorpay Test Mode and reference, configured key ID, matched approved price and cycle count. No checkout was initiated in Phase 35. |
| Trial enrollment | Blocked pending approval and customer flow | Trial parameters are policy fields, but no customer enrollment action is exposed. Do not turn on the synthetic 1-day fixture as a commercial term. Approval of eligibility, duration, payment-method requirement, one-trial limit, abuse controls, and post-expiry restriction is required before implementation is enabled. |
| Automatic renewal | Provider-managed, locally synchronized; external behavior unverified | Verified provider lifecycle processing persists renewal/payment state. The UI has no manual-renew action. Retry schedule, grace duration and access restriction require renewal-policy approval. |
| Failed-payment recovery | Guidance only; customer recovery unavailable | No provider retry, resume-authorization or payment-method update operation/route exists. Current provider interface is create/fetch/cancel subscription; payment lookup lives in the concrete provider integration. Do not claim a retry or new payment method is available. Implement a provider-supported customer-authorized recovery flow only after capability and policy are verified. |
| Cancellation | Existing provider-confirmed, policy-gated operation | Adapter supports cancellation and fetch; service requires policy approval and confirms the provider snapshot/effective period before local persistence. Not available until real Test Mode config/policy is enabled and tested. |
| Undo scheduled cancellation | Unsupported by current adapter | No resume/reactivation method or route. Defer until provider capability and approved reactivation window are confirmed. |
| Upgrade/downgrade | Request/review only; provider execution deferred | Review decision is not a plan change. Adapter has no plan-update operation. Do not auto-cancel/recreate or prorate. Requires provider-supported change semantics, approved effective timing/proration/refunds/over-quota rules, customer authorization and reconciliation design. |
| Payment/invoice history | Persisted, tenant-scoped display; invoice download gated | Payment rows contain verified provider state/reference where present. Invoice listing uses persisted records; no document download until an authorized document reference and tenant-protected delivery route exist. |
| Cancel/refund/tax/invoice commercial behavior | Blocked by operator decisions | Exact values and owner sign-off are listed in [`../billing/COMMERCIAL_DECISIONS_REQUIRED.md`](../billing/COMMERCIAL_DECISIONS_REQUIRED.md). |

### External Test Mode procedure

[`../billing/PHASE35_RAZORPAY_TEST_MODE_PROCEDURE.md`](../billing/PHASE35_RAZORPAY_TEST_MODE_PROCEDURE.md) contains the preflight, existing isolated synthetic test command, four-plan verification, one authorized customer checkout, signed webhook, verified payment/period/entitlement assertions, renewal/failure/cancellation checks, replay/reconciliation, cleanup, and redacted evidence checklist. The runbook is prepared only. No provider API request, Dashboard change, external webhook delivery, or checkout was performed. External verification requires explicit authorization after commercial approvals and secure Test Mode configuration are available.

### Production infrastructure evidence review

This is a source/configuration review only; it is not evidence from a connected production host or `bidmi_dev`.

| Gate | Repository evidence reviewed | Remaining production evidence / blocker |
|---|---|---|
| PostgreSQL migrations and index drift | Phase 34 report records 88 migrations applied on disposable PostgreSQL. Migration safety checks passed in that run. | No current read-only production or `bidmi_dev` ledger/catalog inspection was performed in Phase 35. Resolve target-specific pending migration/checksum and partial-index/legacy-index drift before deployment; do not apply destructive diff suggestions. |
| Existing customer-data compatibility | Application retains legacy `billingEnforced=false` compatibility; previous local tests cover this path. | Production tenant/subscription/payment rows and duplicate-current-subscription conditions have not been inspected in this phase. Require target-specific, read-only preflight and reviewed impact plan. |
| Backup and isolated restore | Compose backup service and `infra/scripts/run-backup.sh` define encrypted database/upload backup. Script can degrade immutable protection when filesystem support is unavailable. | No fresh production backup, integrity verification, immutable/off-site confirmation, or production-matched restore rehearsal is evidenced. A successful disposable migration rehearsal is not a production backup. |
| Razorpay credentials/webhook secrets | Runtime validates provider mode, credentials, Test Mode approval reference, webhook secret and previous-secret expiry. | Presence/validity/rotation of any production or Test Mode secrets was not checked. Keep live mode disabled; verify secrets in the approved secret manager without printing values. Verify endpoint routing, raw-body preservation, alerts and key rotation. |
| SMTP and notifications | EmailOutbox supports transactional intent, claiming, retries and tests. The application starts the webhook worker when configured. | The exposed SMTP credential still requires rotation. `EmailOutboxWorker` exists but is not started by the application runtime reviewed here; production durable email delivery is therefore not operationally verified. Do not enable real SMTP until credential rotation, worker process ownership/health/recovery, and delivery monitoring are approved and tested. |
| Docker/Nginx | Compose defines isolated networks, loopback-bound host ports, backend/frontend health checks, resource/security controls, and backup service; Nginx configuration defines HTTPS proxying and rate limits. | No target-host `docker compose config`, image/signature review, `nginx -t`, certificate check, firewall/routing verification, or live health result was run. Validate against the release environment with secrets redacted. |
| Health and monitoring | Container health checks exist for PostgreSQL, ClamAV, API, frontend and backup dependency readiness. | No external alert delivery, SLO/error dashboards, webhook/outbox queue-age alarms, failed reconciliation alerts, or on-call ownership evidence was supplied. |
| Rollback | Deployment runbook requires environment-matched restore or reviewed forward correction and warns that code rollback does not reverse schema/data changes. | No release-specific rollback rehearsal, recovery time/data objectives, or approved change window evidence exists. |
| Release authorization | `npm run test:release-gate` policy tests passed in Phase 34. | `npm run release:check` was not run because the approved environment evidence JSON was not supplied. Policy tests are not operator sign-off. |

### Exact approvals and remaining gates

1. Approve BASIC/BUSINESS monthly and annual prices/currencies, four matching Test Mode Plan IDs, recurrence cycle counts, and price/tax presentation. No values are inferred from the synthetic `TEST_ONLY` fixture.
2. Approve trial eligibility/length, renewal retry/grace/restriction, cancellation/reactivation, refund, tax/invoice authority, and plan-change effective date/proration/over-quota treatment. The complete decision sheet is the single source for these inputs.
3. Provide valid Test Mode credentials and webhook secrets through the approved secret manager; verify rotation, endpoint routing, and the signed-event path. Explicitly authorize the first external Test Mode checkout/API request.
4. Rotate the previously exposed SMTP credential and approve the production outbox worker deployment/monitoring before real email delivery.
5. Complete target-environment migration/index/data preflight, fresh verified backup and separate restore rehearsal; do not migrate `bidmi_dev` or production without a separately authorized change.
6. Supply production Docker/Nginx/TLS/health/monitoring/rollback evidence and the operator-approved release-evidence JSON; obtain release owner approval.

### Phase 35 verification run (2026-10-29)

| Check | Result | Exit / cleanup |
|---|---:|---|
| Full isolated backend suite | 240 passed, 0 failed, 0 skipped; all 88 migrations applied to disposable PostgreSQL | Exit 0; PostgreSQL `server stopped`; temporary database directory absent after run. |
| Backend TypeScript | `npm run typecheck` passed | Exit 0. |
| Backend production build | `npm run build:production` passed | Exit 0. |
| Prisma validation | Passed | Exit 0. |
| Migration safety | 3 passed, 0 failed, 0 skipped | Exit 0. |
| Isolation policy | 5 passed, 0 failed, 0 skipped | Exit 0. |
| Release-gate policy | 6 passed, 0 failed, 0 skipped | Exit 0. |
| Frontend lint | Passed | Exit 0. |
| Frontend production build | Passed; existing Vite `__dirname` config-loader warning | Exit 0. |
| Authenticated grouped browser suite | 40 passed, 0 failed, 1 skipped | Exit 0; disposable PostgreSQL stopped and temporary fixture directory absent. |
| Production-bundle-only browser case | 1 passed, 0 failed, 0 skipped; this is the grouped suite's production-only skip | Exit 0. |
| Operator release evidence (`npm run release:check`) | Not run; approved environment-evidence JSON was not supplied | Not evaluated; policy tests are not operator evidence. |

An initial browser attempt in the restricted sandbox failed with loopback `EACCES` before browser tests and cleaned its disposable database. The unchanged guarded command succeeded via the approved host-side boundary above. The successful grouped browser run used synthetic identities and disposable PostgreSQL; no real provider or SMTP traffic was initiated.

**Phase 35 release verdict:** local synthetic billing behavior remains **PASS WITH GATED FEATURES**; customer billing-product completeness remains **NO-GO**; external Razorpay Test Mode is **NOT VERIFIED / NOT READY**; production is **NO-GO** until the commercial, provider, target-database, notification-worker, backup/restore, monitoring, and operator-evidence gates above are closed.

## Phase 36 operational readiness (2026-10-29)

### Newly implemented operational capabilities

- EmailOutbox now has a dedicated, opt-in process (`npm run start:email-outbox`) and a separate Compose service under profile `email-outbox`. It does not start inside the API process. It requires explicit enablement, a recorded SMTP-rotation approval reference, and complete SMTP configuration; startup verifies SMTP before polling. The Compose service is isolated to the backend network, non-root, read-only, capability-restricted, has an internal health check and bounded stop grace. No worker was started and no SMTP connection was made in this phase.
- The worker exposes a loopback-only health endpoint, batch counters, bounded graceful stop, and stale-claim recovery through the existing lease. Worker process restart/recovery and fake transport were exercised against disposable PostgreSQL; delivery remains at-least-once across the send/record-success crash window.
- Webhook worker health counters are surfaced without payloads/secrets, and repeated batch failures degrade API health. This observes repeated processing errors; alert delivery, queue-age thresholds and an on-call receiver still need environment wiring.
- Backup creation now writes SHA-256 sidecars for encrypted database and uploads artifacts. `infra/scripts/verify-backup-artifacts.sh` checks sidecar hashes, decryption, gzip integrity, plain-dump identity and uploads archive readability without connecting to a database.
- `infra/scripts/restore-backup-isolated.sh` is a separate restore path. It accepts only a loopback target with a `bidmi_restore_test_` database name in a high port, checks the encrypted dump and sidecar, and refuses a non-empty `public` schema. It does not create a database or drop schema objects. A failed restore can partially populate only that disposable target, which must be discarded by its owner/test harness.

### Operational checks and remaining evidence

| Gate | Phase 36 result | Remaining evidence |
|---|---|---|
| Worker startup/restart/shutdown | Local fake-transport PostgreSQL test passed; separate process build/config is implemented. The actual opt-in deployment process was not started. | SMTP credential rotation and approval reference; deployment-environment health/restart test after authorization. |
| Webhook retry/reconciliation observability | Safe counters and degraded readiness are implemented; local regression is included below. | Provider-independent alert routing, queue-age/reconciliation dashboards and operator ownership. |
| Chargeable policy/capability gating | Existing approved-policy checks remain fail-closed; plan review approval remains a review status, not a completed plan change. | Commercial approvals and verified provider capabilities; no policy values inferred. |
| Migration/index drift | Migration safety and all repository migrations are tested on disposable PostgreSQL only. | Current `bidmi_dev` and production catalog/history have not been inspected in this phase. No migration was applied. Resolve target-specific index drift with read-only evidence before any authorized change. |
| Docker Compose / Nginx | Compose service source reviewed. | Host Docker daemon/config validation and target Nginx `nginx -t` were not available as release-host evidence in this report; do not treat source review as runtime validation. |
| Health endpoints | Backend API and worker health implementation exists; disposable worker health was exercised. | Production health probes, alert delivery and sustained monitoring evidence remain absent. |
| Backup integrity / restore | Scripted verifier and isolated-only restore path added; shell syntax was checked. | Synthetic end-to-end verifier execution could not pass in the available Windows Git-shell boundary: its `/tmp/...` key path is not readable by native Windows OpenSSL (`Can't open file /tmp/...`). A native OpenSSL round-trip succeeds, but the script itself still needs execution in its intended Linux container. No disposable PostgreSQL restore was run because Docker daemon and local `psql` were unavailable. No production artifact was inspected. |
| Rollback/recovery | Existing restore documentation warns that the legacy `restore-backup.sh` drops/recreates `public`; it is not a routine verification utility. Use only the isolated helper for disposable rehearsal. | Release-specific rollback rehearsal, approved RPO/RTO and recovery owner. |
| Release authorization | Existing release policy tests remain available. | Approved environment evidence JSON and operator sign-off were not supplied; `npm run release:check` must not be passed fabricated evidence. |

### Phase 36 verification

| Check | Result | Exit / cleanup |
|---|---:|---|
| EmailOutbox PostgreSQL integration (claim concurrency, retry, terminal failure, worker fake delivery, graceful stop, restart recovery) | 7 passed, 0 failed, 0 skipped | Exit 0; all 88 migrations ran in disposable PostgreSQL and server stopped. |
| Backend TypeScript | Passed | Exit 0. |
| Backend production build | Passed; API, EmailOutbox worker and seed bundles generated | Exit 0. |
| Prisma validation | Passed | Exit 0. |
| Migration safety | 3 passed, 0 failed, 0 skipped | Exit 0; separate from the full suite’s 88-migration disposable deployment. |
| Isolation policy | 5 passed, 0 failed, 0 skipped | Exit 0. |
| Release-gate policy | 6 passed, 0 failed, 0 skipped | Exit 0; operator release evidence was not supplied. |
| Frontend lint | Passed | Exit 0. |
| Frontend production build | Passed; existing Vite `__dirname` warning only | Exit 0. |
| Guarded authenticated Playwright groups | 40 passed, 0 failed, 1 skipped | Exit 0; isolated PostgreSQL stopped. The grouped production-only generic-login case is skipped here. |
| Separate production-bundle browser case | 1 passed, 0 failed, 0 skipped | Exit 0; covers the grouped skip. |
| Docker Compose config | Passed with a temporary synthetic env/config copy and placeholder values only | Exit 0; no service was started. `docker info` could not reach a running daemon. |
| Nginx validation | Not run | `nginx` binary is unavailable on this host; target-host `nginx -t` remains required. |
| Backup verifier / restore rehearsal | Shell syntax passed; integrity script did not complete; restore not run | Verifier execution hit Windows Git-shell `/tmp` path incompatibility with native OpenSSL. Restore is blocked by unavailable PostgreSQL client/daemon. |
| Operator release evidence (`npm run release:check`) | Not run | Approved environment-evidence JSON was not supplied; policy tests are not operator evidence. |

**Phase 36 release decision:** local operational implementation is **PARTIAL / PASS WITH GATED FEATURES**. External Razorpay Test Mode remains **NOT VERIFIED / NOT READY**. Production remains **NO-GO**: SMTP rotation/approval, provider/commercial evidence, target database/index preflight, verified backup artifact and isolated restore rehearsal, deployment-host Nginx/TLS checks, monitoring/rollback evidence and operator release approval remain outstanding.

## Phase 37 production-environment verification (2026-10-29)

### Backup integrity and isolated restore

- `infra/scripts/verify-backup-artifacts.sh` now passes the encryption key to OpenSSL through its environment interface instead of writing a key file. It creates mode-restricted temporary decrypted files and removes them on success and failure. Its checksum-sidecar parser rejects missing, malformed, wrong-name and invalid-digest sidecars before decryption. Encryption remains AES-256-CBC with PBKDF2-SHA256 and 1,000,000 iterations; the existing SHA-256 ciphertext checksums were retained. This repository's backup format uses SHA-256 checksums, not a separate keyed HMAC sidecar.
- The verifier and isolated restore helper now identify a plain `pg_dump` artifact by its actual second header line (`-- PostgreSQL database dump`), following the initial comment line. The prior line-1 check rejected a valid synthetic `pg_dump` output and was corrected after the disposable rehearsal exposed it.
- `backend/test/backup-artifact-integrity-rehearsal.mjs` creates synthetic encrypted artifacts only and verifies acceptance, modified ciphertext rejection, missing/malformed sidecar rejection, wrong-key rejection and temporary-file cleanup. The full `backend/test/backup-recovery-rehearsal.mjs` creates a unique disposable PostgreSQL cluster, synthesizes a schema/record backup, restores it to a second empty disposable database, compares schema and records, and verifies refusal of a nonempty target, shared database names and a non-loopback host. It stops PostgreSQL and removes its unique temporary directory.

| Command | Result | Exit / cleanup |
|---|---:|---|
| `npm run test:backup-integrity` | 4 passed, 0 failed, 0 skipped | Exit 0; synthetic artifact and temporary directories removed. |
| `npm run test:backup-recovery` | 8 passed, 0 failed, 0 skipped | Exit 0; synthetic PostgreSQL source/restore databases compared, server stopped, unique temporary directory removed. No existing database was addressed. |
| `npm run typecheck` | Passed | Exit 0. |
| `npx prisma validate` | Schema valid | Exit 0. |
| `npm run test:migrations:safety-audit` | 3 passed, 0 failed, 0 skipped | Exit 0; read-only migration policy test. |
| `npm run test:isolation-policy` | 5 passed, 0 failed, 0 skipped | Exit 0. |
| `npm run test:release-gate` | 6 passed, 0 failed, 0 skipped | Exit 0; policy tests only, not operator release evidence. |

The first rehearsal attempt found a test-harness issue: `pg_ctl`-spawned PostgreSQL did not remain available to the parent test process on this Windows host, and the verifier assumed the wrong `pg_dump` header line. The harness now runs PostgreSQL as a detached disposable child with bounded startup/connection handling and preserves the original failure if cleanup has an error. The corrected end-to-end restore rehearsal above completed successfully. No temporary test clusters remain.

### Deployment-host and shared-database preflight

| Check | Phase 37 evidence | Result / blocker |
|---|---|---|
| Local Docker/Compose versions | Docker 29.8.2; Compose v5.6.0 | CLI present. |
| Local Compose source syntax | `docker compose ... config --quiet` using a temporary copy and synthetic placeholder values | Exit 0; no service was started. This is local configuration validation, not deployment-host validation. |
| Docker daemon/container health | `docker info` | Exit 1: cannot open `//./pipe/dockerDesktopLinuxEngine`; Docker daemon unavailable. No containers were started or restarted. |
| Nginx syntax/TLS/firewall/ports/resources/volumes/log rotation | No deployment host session or Nginx executable was available | Not verified. No host settings were changed. |
| Deployment database migration/index/tenant-data preflight | No authorized deployment database connection or target identity was supplied | Not run. No query or write was made to `bidmi_dev`, production or another shared database; therefore this phase makes no migration-safety claim for those targets. |
| Health, webhook/outbox monitoring and worker recovery in deployment | Repository configuration/source only; local worker baseline remains the Phase 36 synthetic evidence | Production process health, queue-age alerting, reconciliation alert routing and operator monitoring remain unverified. |
| Backup retention/off-site/restore policy | Synthetic artifact and isolated restore only | Production backup freshness, storage permissions, retention, off-site copy, immutable protection, and production-matched restore remain unverified. |
| Release evidence | Release-gate policy suite passed; no operator evidence JSON or release-owner sign-off supplied | Runtime release authorization remains blocked; no evidence file was fabricated. |

### Phase 37 decision

Synthetic backup integrity and isolated PostgreSQL restore are **VERIFIED LOCALLY**. Local Compose syntax, Prisma schema, TypeScript, migration-safety, isolation and release-policy checks passed. The designated deployment host and deployment database were not accessed; production Docker/Nginx/TLS/firewall/health/monitoring and database migration/index preflight remain **UNVERIFIED**. Razorpay Test Mode remains **NOT VERIFIED** and production remains **NO-GO** pending the commercial approvals, authorized provider checkout/webhook evidence, SMTP credential rotation and delivery approval, target-specific migration/data preflight, production backup/restore evidence, host monitoring/rollback evidence, release-evidence JSON and release-owner sign-off.

## Phase 38 Razorpay Test Mode readiness (2026-10-29)

### Commercial decision status

[`../billing/COMMERCIAL_DECISIONS_REQUIRED.md`](../billing/COMMERCIAL_DECISIONS_REQUIRED.md) still marks all commercial values **PENDING**. The synthetic `TEST_ONLY` price is not an approval and was not used to infer a customer price. Before Test Mode checkout, the decision owner must record the exact value, approving owner, date, durable reference, and effective date for each item below:

| Missing approval | Exact input required |
|---|---|
| BASIC monthly / annual and BUSINESS monthly / annual | Amount in minor units, currency, tax-inclusive/exclusive basis and tax rule, effective date, approved `PlanPrice` version, and matching Razorpay Test Mode Plan ID for each variant. |
| Subscription recurrence | Approved monthly and annual cycle counts and behavior at term end. |
| Trial | Enabled/disabled, eligible organization criteria, duration, one-trial limit, payment-method requirement, abuse controls, and post-expiry access behavior. |
| Renewal and recovery | Provider retry behavior, application retry schedule, grace period, entitlement restriction, customer recovery/authorization path, and notification schedule. |
| Cancellation/reactivation | Immediate or period-end effective timing, effective-date handling, reactivation eligibility/window, and retention/export/deletion policy. |
| Upgrade/downgrade | Eligibility and customer authorization, effective timing, proration/credit/refund treatment, and over-quota handling. |
| Tax and invoices | GST/tax basis, classification/rate source and place-of-supply rule; invoice issuer, authoritative document source, numbering, retention, download and credit-note/refund rules. |
| Entitlement and legacy tenants | Explicit approval/reference to enable paid entitlement activation; approved mapping for any existing organization before changing its legacy access. |

Until those decisions and references exist, checkout, trial issuance, paid entitlement activation, tax/invoice issuance and customer plan changes remain gated.

### Provider and UI preflight

- Checkout is fail-closed: absent `BILLING_COMMERCIAL_POLICY_JSON` resolves to the pending policy; `commercialPolicyBlockers` blocks checkout. The Billing UI disables checkout unless the server-provided price is available, the user can administer billing, and no current subscription blocks a second checkout. Server checkout revalidates policy, organization, role and price.
- Checkout callback data is sent to `CheckoutVerificationService`; server signature checks and authoritative provider subscription/payment fetches must pass before payment persistence or entitlement activation. A browser callback or accepted webhook alone does not activate paid access. Existing tests cover invalid signatures, mismatched provider payment/subscription/price, unsupported states, replay and a foreign-organization lookup.
- Cancellation is requested through the provider adapter only after explicit cancellation policy approval and provider confirmation. Plan changes remain review requests; the current subscription adapter supports create, fetch and cancel, but no direct plan-update operation. Review approval does not change provider subscription, local plan or entitlement. No undo/reactivation action is claimed.
- [`PHASE35_RAZORPAY_TEST_MODE_PROCEDURE.md`](../billing/PHASE35_RAZORPAY_TEST_MODE_PROCEDURE.md) is the operator runbook. It requires a synthetic Buyer/organization, an approved plan, one customer-authorized Test Mode checkout, server verification, raw-body signed webhook, durable inbox processing, persisted payment/period evidence, entitlement assertion, replay check, and then authorized renewal/failure/cancellation checks and cleanup. It remains prepared and unexecuted externally.

### Isolated configuration availability

Presence-only checks were made without displaying or using values. `backend/.env.development` has a `rzp_test_`-prefixed key ID and populated API/webhook key fields, but it is ordinary development configuration, not an isolated Test Mode environment. It does not select `razorpay_test`; Test Mode approval is not enabled, the approval reference is missing, webhook ingress is disabled, and `BILLING_COMMERCIAL_POLICY_JSON` is absent. No `.env.test` exists. No provider API/webhook request was made. Approved Test Mode Plan IDs, an isolated provider environment, webhook destination ownership/configuration, and Dashboard state are **not available/evidenced**. Live mode was not authorized.

### Phase 38 local verification

| Check | Result | Exit |
|---|---:|---:|
| Focused commercial policy, checkout, callback verification, cancellation, provider config, HMAC, webhook runtime/router tests (8 files) | 37 passed, 0 failed, 0 skipped | 0 |
| Backend TypeScript | Passed | 0 |
| Backend production build | Passed; API, EmailOutbox worker and seed bundles generated | 0 |
| Prisma validation | Schema valid | 0 |
| Frontend lint | Passed | 0 |
| Frontend production build | Passed; existing Vite `__dirname` config-loader warning | 0 |

No application code changed and no new test was required by these checks. The complete backend and Playwright suites were not rerun in Phase 38; the previously recorded baselines remain historical evidence only. No database was queried or changed.

### Operator authorization gate and release decision

Before the first external request, an authorized operator must: (1) approve and durably record every commercial decision above; (2) provision a separately isolated Test Mode environment, inject Test Mode-only credentials and an approved webhook secret, record the Test Mode approval reference, and verify Live Mode is disabled; (3) create/verify exactly four Test Mode Plans against approved prices and cycle counts; (4) configure and verify the owned HTTPS webhook destination, raw-body delivery and monitoring; and (5) explicitly authorize one synthetic-customer checkout and provider-side Test Mode verification. Do not use `backend/.env.development` as proof of isolated provider readiness.

Then follow Gates 3–5 of the existing Test Mode procedure and retain redacted evidence for provider subscription/payment state, signed event and inbox progression, persisted billing period/payment, entitlement before/after, replay idempotency, failure/cancellation, and cleanup. Separately rotate the previously exposed SMTP credential and authorize any real delivery test. No external checkout, provider request, Dashboard change or real email was performed in Phase 38.

**Phase 38 verdict:** local policy/security tests and builds **PASS**; commercial checkout remains fail-closed; isolated Razorpay Test Mode is **NOT READY / NOT VERIFIED** pending approvals/configuration/authorization; production remains **NO-GO** pending external provider evidence, SMTP rotation and approval, deployment-host/database/backup/monitoring/rollback evidence, release-evidence JSON and release-owner sign-off.

## Phase 39 final pre-launch checks (2026-10-29)

### Executable configuration preflight

Added `npm run release:preflight` and `npm run test:release-config-preflight`. The command evaluates the current process environment and an optional operator evidence JSON selected through `BIDMI_RELEASE_PREFLIGHT_EVIDENCE_FILE`; it does not load or print an env file, start a worker/provider, make network calls, or mutate a database. Output contains fixed check names and status enums only. It validates Test Mode selection and key-ID prefix, live-mode disablement, explicit Test Mode approval, complete commercial policy plus exactly four distinct BASIC/BUSINESS monthly/annual mappings, webhook signing configuration, rotated-SMTP approval and bounded worker settings, backup/restore evidence, migration identity/history/drift review, and target-host/deployment/monitoring evidence. Synthetic/placeholder approval references do not satisfy commercial approval. Provider-side existence of configured Plan IDs remains externally unverified.

Current process-only preflight result (`npm run release:preflight`, exit 1):

| Check | Status |
|---|---|
| Razorpay Test Mode | MISSING |
| Live Mode disabled | VALID |
| Test Mode approval | MISSING |
| Approved commercial policy | MISSING |
| Four plan mappings | MISSING |
| Webhook signing | MISSING |
| Email worker approval/configuration | DISABLED (fail-closed) |
| Backup and isolated restore evidence | MISSING |
| Database migration preflight evidence | MISSING |
| Deployment host and monitoring evidence | MISSING |

The deployment evidence JSON shape requires backup `approvalRef`, `artifactAvailable`, `integrityVerified`, `isolatedRestoreVerified`; migration `approvalRef`, `targetIdentityVerified`, `ledgerComplete`, `driftReviewed`, `pendingReviewed`; and deployment `approvalRef` plus booleans for host authorization, Compose, Nginx, TLS, firewall, health checks, worker startup, monitoring, and rollback. This is evidence intake only; it cannot verify those facts independently. The existing `npm run release:check <evidence.json>` remains the stricter source/migration-manifest and operator-evidence release gate.

### Phase 39 verification

| Command/check | Result | Exit / notes |
|---|---:|---|
| `npm run test:release-config-preflight` | 4 passed, 0 failed, 0 skipped | 0; includes secret-redaction, fail-closed, live-mode, policy-shape and evidence-shape cases. |
| `npm run release:preflight` | 10 named statuses; not ready | 1, expected because required production/operator inputs are absent; no secret values printed. |
| `npm test` (isolated PostgreSQL, final run after preflight refinements) | 251 passed, 0 failed, 0 skipped | 0; 88 migrations applied to a unique disposable database; PostgreSQL stopped cleanly. |
| `npm run typecheck` | Passed | 0. |
| `npx prisma validate` | Passed | 0; schema valid. |
| Backend `npm run build:production` | Passed | 0; API, EmailOutbox worker and seed bundles built. |
| `npm run test:migrations:safety-audit` | 3 passed, 0 failed, 0 skipped | 0. |
| `npm run test:isolation-policy` | 5 passed, 0 failed, 0 skipped | 0. |
| `npm run test:release-gate` | 6 passed, 0 failed, 0 skipped | 0; policy unit tests, not operator approval evidence. |
| EmailOutbox worker config tests | 3 passed, 0 failed, 0 skipped | 0; disabled by default and explicit SMTP rotation approval required. |
| Frontend `npm run lint` | Passed | 0. |
| Frontend `npm run build` | Passed | 0; Vite `__dirname` loader warning removed using ESM `fileURLToPath`. |
| Guarded Phase 31 authenticated Playwright runner | 40 passed, 0 failed, 1 skipped | 0; registration, authenticated Buyer/Vendor/Platform, procurement, pricing and billing groups. Generic tenant-context login case remains skipped in this runner. Temporary PostgreSQL, API, fake-email worker and Vite were stopped by runner. |

Frontend is JavaScript/JSX only: no `.ts`/`.tsx` sources or frontend `tsconfig.json` are present, so a separate frontend TypeScript check is not applicable. Lint and production build passed. The full authenticated browser run required the approved host-side boundary after the sandbox run failed with loopback `EACCES`; no firewall or PostgreSQL configuration was changed.

### Deployment operator read-only preflight checklist

Run these commands only on the explicitly approved deployment host, with its authorized service identity and protected secret files. They inspect configuration/state; do not start, stop, restart, reload, deploy or migrate services during this preflight.

```sh
# Versions and Compose syntax only; --quiet avoids rendering interpolated secrets.
docker version
docker compose --env-file /secure/path/bidmi.env -f /opt/bidmi/infra/docker-compose.yml config --quiet

# Existing runtime state and health/restart policy; do not dump container environment.
docker compose --env-file /secure/path/bidmi.env -f /opt/bidmi/infra/docker-compose.yml ps --all
docker inspect --format '{{.Name}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} restart={{.HostConfig.RestartPolicy.Name}} readonly={{.HostConfig.ReadonlyRootfs}}' $(docker compose --env-file /secure/path/bidmi.env -f /opt/bidmi/infra/docker-compose.yml ps -q)

# Nginx syntax is read-only; do not reload it.
sudo nginx -t

# TLS validity for the approved hostname; use the actual operator-approved host value.
printf '' | openssl s_client -connect "$BIDMI_APPROVED_HOST:443" -servername "$BIDMI_APPROVED_HOST" 2>/dev/null | openssl x509 -noout -dates -checkend 2592000

# Listening sockets and firewall policy.
sudo ss -lntup
sudo ufw status verbose

# Database catalog checks use a preconfigured protected libpq service; no URL/password on command line.
PGSERVICE=bidmi_release_readonly psql -X -v ON_ERROR_STOP=1 -c 'BEGIN READ ONLY; SELECT migration_name, finished_at, rolled_back_at FROM public."_prisma_migrations" ORDER BY started_at DESC; SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = '\''public'\'' ORDER BY tablename, indexname; ROLLBACK;'

# Verify a named backup artifact via the repository verifier; do not restore over a shared database.
/opt/bidmi/infra/scripts/verify-backup-artifacts.sh /secure/backup/path/<approved-artifact>
# Restore rehearsal must target a separately created disposable loopback database, never bidmi_dev/production.
```

Additionally, the operator must inspect alert delivery and queue-age/reconciliation dashboards, confirm backup retention and isolated restore evidence, compare migration ledger/checksums and actual partial-index predicates, verify no duplicate current subscriptions under the predicate, and record rollback owner/procedure. Existing Compose defines the EmailOutbox worker as an opt-in `email-outbox` profile with restart policy, health check, non-root/read-only settings and resource limit; it was not started. The API starts the durable webhook worker only when webhook runtime configuration is enabled. No deployment host was accessed in this phase, so host health, TLS, firewall, monitoring, migration/index compatibility and recovery state remain UNVERIFIED.

### Phase 39 readiness decision

Local implementation and automated checks are **PASS** for the preflight command, 251 isolated backend tests, backend typecheck/build, Prisma validation, migration/isolation/release policy tests, frontend lint/build, and 40 authenticated browser executions. One generic-login browser case remains skipped by the guarded suite. `bidmi_dev` and production were not modified. Razorpay external Test Mode remains **NOT READY / NOT VERIFIED** pending commercial approvals, isolated approved Test Mode credentials and four provider-created/verified plan mappings, webhook destination/signing approval, and explicit authorization for a synthetic checkout. Real SMTP remains disabled until credential rotation and delivery authorization. Deployment host/database/backup/restore/monitoring/rollback evidence is absent. **Production: NO-GO.**

## Phase 40 release gate closure (2026-10-29)

### Operator decisions still required

No approvals were present in `COMMERCIAL_DECISIONS_REQUIRED.md` during this run; all listed decisions remain pending. Before constructing approved policy or mapping `PlanPrice` records, the designated owners must provide the following exact values and durable approval references:

| Decision | Values/approval evidence required |
|---|---|
| BASIC monthly, BASIC annual, BUSINESS monthly, BUSINESS annual | For each: amount in minor units, currency, tax-inclusive/exclusive treatment, effective date, `PlanPrice` version, and matching Razorpay Test Mode Plan ID. |
| Subscription term | Offered intervals, monthly/annual cycle counts, and end-of-term behavior. |
| Tax and invoices | Tax basis/classification/rate source/place-of-supply and CGST/SGST/IGST treatment; legal issuer, authoritative invoice source, numbering, retention/download and credit-note policy. |
| Trial | Enabled/disabled, eligible organizations, duration, one-trial limit, payment-method requirement, abuse controls and post-expiry access. |
| Renewal/recovery | Provider retry behavior, application retry schedule, grace period, restrictions, recovery/authorization path and notification schedule. |
| Cancellation/refund | Effective timing/date, reactivation window, retention/export/deletion; refund eligibility/limits/roles/timing, tax and credit-note treatment. |
| Plan changes | Eligibility and customer authorization, effective date, proration/credit/refund treatment and over-quota behavior. |
| Enterprise and legacy tenants | Quote/contract policy and approved mapping/communications for existing organizations. |

Each decision needs its approving owner, finance/compliance owner where relevant, approval date, durable decision reference, effective date, and affected price version. None is inferred from synthetic fixtures. Checkout remains fail-closed.

### Phase 40 gate execution

| Check | Result | Exit |
|---|---|---:|
| `npm run release:preflight` | Not ready. Live Mode disabled is VALID; Test Mode, approval, commercial policy/four mappings, webhook signing, backup/restore, migration preflight and deployment/monitoring evidence are MISSING; EmailOutbox delivery is DISABLED. Output contained statuses only. | 1 (expected gate block) |
| `npm run release:check` | Not executed against evidence: the operator-approved environment evidence JSON argument is absent. The command emitted its usage requirement. | 2 |

No provider configuration was loaded or printed, no Razorpay request/checkout was made, and no deployment host or shared database was accessed. Therefore provider-side Plan IDs, Test Mode webhook destination/signatures, provider subscription/payment and entitlement evidence are **NOT VERIFIED**. The Phase 39 isolated test/build evidence remains local synthetic evidence only.

### Evidence and sign-offs still missing

- Operator-approved commercial decision records and corresponding application `PlanPrice`/commercial-policy mapping review.
- Separately isolated Razorpay Test Mode configuration, four provider-created/verified Plan IDs, approved webhook secret/destination, and explicit authorization for one synthetic-customer checkout and provider-side failure/cancellation scenarios.
- SMTP credential rotation and delivery approval; EmailOutbox worker remains disabled until that gate is satisfied.
- Authorized target-host/database evidence: migration ledger/checksums, index predicates and tenant compatibility, Docker Compose/Nginx/TLS/firewall/health checks, worker startup/recovery, monitoring/alerts, backup integrity plus isolated restore, and rollback owner/procedure.
- Complete operator evidence JSON, source/release approval and release-owner sign-off for `release:check`.

**Phase 40 decision:** Local preflight and synthetic regression evidence remain valid, but external and target-environment gates are incomplete. Razorpay Test Mode is **NOT VERIFIED**. Production release is **NO-GO**.

## Phase 41 isolated Test Mode preparation (2026-10-29)

### Configuration template and fail-closed validation

Added [`backend/.env.razorpay-test.example`](../../backend/.env.razorpay-test.example). It contains no credentials or approved values: provider mode is `disabled`; Live Mode authorization is false; checkout, webhook ingress and the entitlement bridge are false; the commercial policy and all credential/approval fields are blank. It is a template only and is not loaded by the preflight.

Extended `npm run release:preflight` to report explicit per-variant mappings and individual approval categories (intervals, term, trial, renewal/recovery, cancellation, tax, invoice, plan changes and entitlement activation). Synthetic/placeholder references are not counted as approval. It separately reports checkout/cancellation gates and whether operator evidence for provider Plan ID existence is present. The command only evaluates supplied process configuration and optional evidence JSON; it never starts a provider, worker, server or webhook listener, and prints fixed status values only.

Phase 41 preflight output: **26 checks**; Live Mode disabled `VALID`; Test Mode selection/approval, all four price mappings, commercial approvals, checkout and cancellation gates, webhook signing, provider Plan ID existence evidence, backup/restore, database preflight and deployment evidence `MISSING`; EmailOutbox worker `DISABLED`. Command exit **1**, expected until operator-approved inputs exist. The four missing mapping keys are BASIC monthly/annual and BUSINESS monthly/annual. No provider plans were created or queried.

The template's Razorpay key, webhook secret, approval-reference and commercial-policy fields were checked to be blank. A frontend source/build scan found no Razorpay key-secret, webhook-secret or SMTP password variable names. No secret was added to the template or client bundle. This scoped check does not certify every pre-existing dirty working-tree file or the host's secret store.

### Phase 41 verification

| Check | Result | Exit / notes |
|---|---:|---|
| `node --import tsx --test` for release preflight, commercial policy, checkout, cancellation, Razorpay provider and webhook runtime | 31 passed, 0 assertion failures | The first combined invocation exited 1 because `customer-billing.service.test.mts` requires `DATABASE_URL`; the 31 non-database tests passed, including local signed-webhook tests. |
| `npm run test:release-config-preflight` | 5 passed, 0 failed, 0 skipped | 0; covers secret redaction, missing/placeholder approvals, four-map completeness and duplicate Plan ID rejection. |
| `npm test -- --file src/modules/billing/services/customer-billing.service.test.mts` | 9 passed, 0 failed, 0 skipped | 0; 88 migrations on disposable PostgreSQL; cluster stopped cleanly. |
| Full `npm test` | 252 passed, 0 failed, 0 skipped | 0; 88 migrations on disposable PostgreSQL; cluster stopped cleanly. |
| `npm run typecheck` | Passed | 0. |
| `npx prisma validate` | Passed | 0; schema valid. |
| `npm run test:migrations:safety-audit` | 3 passed, 0 failed, 0 skipped | 0. |
| Status-only `npm run release:preflight` | Not ready; missing approvals/evidence listed above | 1, expected gate block. |

No frontend UI changed. Checkout remains unavailable unless Test Mode, explicit approval, a complete approved price policy, billing customer mapping and entitlement bridge are configured. Cancellation remains blocked unless its policy is approved and the provider confirms the operation. Focused service tests cover those disabled paths; no checkout was initiated.

### Controlled external-call gate

Once an operator has supplied recorded commercial decisions and secure isolated Test Mode configuration, stop before any provider call and obtain explicit authorization for this exact controlled test: one synthetic-customer checkout on an approved BASIC or BUSINESS Test Mode Plan; verify provider subscription and captured payment; receive the signed event at the approved webhook destination; process the durable inbox; verify period/payment persistence and entitlement; replay for idempotency; then exercise only the provider-supported failure and cancellation cases explicitly included in the approval. Do not enable Live Mode or use a real customer payment method. This Phase 41 did not perform or verify any of those external operations.

**Phase 41 decision:** isolated Test Mode is **PREPARED BUT NOT CONFIGURED / NOT VERIFIED**. Operator commercial approvals, secure credentials and external-call authorization remain required. Production remains **NO-GO**; no shared database, production host, provider account, plan catalog or webhook destination was modified or contacted.

## Phase 43 — local implementation and onboarding verification (2026-10-30)

Phase 43 completed the local database-driven plan, buyer registration, plan-selection and approved synthetic trial workflows. This adds local implementation evidence to Phase 41; it does not satisfy external payment or release approvals.

### Verified locally

- Guarded Chromium suite: **51 passed, 0 failed, 2 stage skips; exit 0**. The skipped production-stage scenarios both passed in the production-bundle stage. The run used 91 migrations on its own disposable PostgreSQL cluster, fresh high loopback ports, fake email transport, outbound network blocking, and disabled Razorpay checkout. The temporary database and test services were stopped and removed.
- Plan Management: synthetic Platform Admin created/edited a plan, configured GOLD Procurement with L1 offer, changed publication and trial fields, created a draft price, refreshed to verify persistence, and confirmed unpublished plans and unapproved draft prices were excluded from customer chargeable pricing. Buyer and Vendor access was denied.
- Onboarding/trial: synthetic Buyer registered and verified through fake email, signed in, viewed eligible plan choices, and enrolled once in the explicitly synthetic test policy. The TRIAL entitlement activated, repeated enrollment and cross-tenant attempts were denied, and no Razorpay network request occurred. A database-clock alignment defect in trial end calculation was fixed.
- Backend tests: **254 passed, 0 failed, 0 skipped; exit 0**. This includes disposable PostgreSQL integration coverage for fake-provider checkout/verification, activation, renewal, payment failure, cancellation transitions, duplicate webhook delivery, trial expiry and tenant-scoped persistence.
- Backend typecheck/build, Prisma validation, migration safety (3/3), frontend lint and frontend build all exited 0.

### External configuration remains outstanding

The local synthetic policy is confined to tests and must not be promoted to customer configuration. Production/Test Mode is still **NOT CONFIGURED / NOT VERIFIED**. Required external steps remain:

- Finance/commercial approval and durable records for actual Basic/Business/Enterprise prices, billing intervals and terms, trial rules, renewal/recovery, cancellation/refund, tax/invoice treatment, plan changes, and entitlement activation/legacy mapping.
- Approved Razorpay Test Mode credentials and provider-created Plan IDs for each approved price; explicit authorization for a single synthetic-customer external checkout; signed webhook secret and destination verification. No Razorpay request was made in Phase 43.
- SMTP credential rotation and delivery approval before enabling the email outbox worker. The Phase 43 fake email worker did not contact SMTP.
- Target-environment migration/backup/restore/deployment/monitoring evidence and release-owner sign-off.

**Phase 43 decision:** local implementation and synthetic acceptance checks passed. Payment-provider verification remains **NOT VERIFIED**, email delivery remains **DISABLED**, and production remains **NO-GO** until the external approvals and operational evidence above are supplied.

## Phase 44 — manually controlled Razorpay Test Mode (2026-10-30)

### Existing Billing workspace controls

Added a **Razorpay Test Mode** tab inside the existing Platform Admin Billing workspace (`/platform/billing`); no separate admin portal was created. The screen supports status-only **Check Configuration**, local **Verify Plan Mappings**, separately gated **Verify Provider Connection**, audited environment-scoped **Enable Test Checkout** and **Disable Test Checkout**, current status, and operator audit history. Configuration inspection does not call Razorpay. Provider verification is a separate operator action that performs read-only plan fetches only after its independent authorization and confirmation are supplied.

Manual state is recorded in append-only audit records with operator, timestamp, environment scope, action, and approval reference. Enabling is rejected server-side unless the deployment-specific scope, Test Mode-only configuration, all readiness checks, and explicit operator confirmation pass. Disabling blocks new checkout initiation immediately while leaving callbacks, webhook reconciliation, and existing subscriptions available for safe processing. Buyer checkout availability follows the same persisted gate. Existing role authorization denies Buyer/Vendor access to Platform Admin controls. The setting cannot authorize Live Mode.

### Local verification

| Check | Result | Exit / notes |
|---|---:|---|
| Focused guarded Chromium Test Mode run | **8 passed, 0 failed, 1 skipped** | 0; includes 7 authenticated prerequisites and 1 UI enable/disable, refresh-persistence, audit-history flow. The skipped case is production-bundle-only and excluded in this focused run. |
| Existing full guarded Chromium run | **52 passed, 1 failed, 2 skipped** | 1; a Procurement quotation-submit case timed out once because the synthetic Vendor action was disabled. The same case passed in the runner's subsequent Procurement-PO stage. Treat the full suite as **not fully green** pending a clean rerun. |
| Full backend suite | **260 passed, 0 failed, 0 skipped** | 0; disposable PostgreSQL, stopped cleanly. |
| Focused billing unit/service checks | **21 passed, 0 failed, 0 skipped** | 0; includes disabled-checkout and fully approved synthetic status evaluation; no network/provider call. |
| Backend TypeScript | Passed | 0. |
| Backend production build | Passed | 0. |
| Prisma validation | Passed | 0. |
| Migration safety audit | **3 passed, 0 failed, 0 skipped** | 0. No migration was added or applied to a shared database. |
| Frontend lint and production build | Passed | 0. |
| Browser runner syntax check | Passed | 0. `git diff --check` exits 1 on trailing whitespace in pre-existing generated Prisma client diffs; no change was made to unrelated generated output. |

The focused and full browser runners used the repository's guarded isolated-backend runner, disposable PostgreSQL, loopback-only services, synthetic test data, and blocked external network. The activation test explicitly confirmed no Razorpay browser request. Disposable clusters were stopped. No changes were made to `bidmi_dev` or production.

The synthetic browser configuration created four nonchargeable mapping fixtures only in disposable test data. This is not evidence that the deployed database contains approved prices or provider Plan IDs. No external credentials were loaded, no Razorpay connection or plan fetch was performed, and no checkout, payment, webhook delivery, subscription renewal, cancellation, or entitlement activation from an actual provider event was performed.

### Configuration required before activation

Populate approved deployment secrets/configuration through the existing secret-injection path, not the frontend or database. The template is [`backend/.env.razorpay-test.example`](../../backend/.env.razorpay-test.example) and intentionally leaves values blank and gates disabled. Required settings include:

- `BILLING_CONTROL_ENVIRONMENT` with the exact isolated deployment scope; `BILLING_PROVIDER_MODE=razorpay_test`; `BILLING_LIVE_MODE_AUTHORIZED=false`.
- `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` from approved Test Mode credentials.
- `BILLING_RAZORPAY_TEST_APPROVED=true` and `BILLING_RAZORPAY_TEST_APPROVAL_REF`, plus a separately approved `BILLING_RAZORPAY_TEST_ACTIVATION_APPROVAL_REF`.
- Four effective, approved database `PlanPrice` mappings—BASIC monthly/annual and BUSINESS monthly/annual—whose amount, currency, interval/cycle count and unique Test Mode provider Plan ID match the recorded commercial policy. `BILLING_COMMERCIAL_POLICY_JSON` must contain the corresponding approved policy.
- Separate external verification authorization: `BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED=true` and `BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF`. Provider verification fingerprints are tied to the current scope, key id, activation reference, plan mappings and approvals; changed inputs require re-verification.
- Approved webhook configuration and ingress: `BILLING_RAZORPAY_WEBHOOK_ENABLED=true`, `BILLING_RAZORPAY_WEBHOOK_HTTPS_VERIFIED=true`, and `BILLING_RAZORPAY_WEBHOOK_HTTPS_APPROVAL_REF`, with the endpoint's public HTTPS ownership/routing and signed delivery independently verified.
- Explicitly approved entitlement mapping and `BILLING_ENTITLEMENT_BRIDGE_ENABLED=true`; plus `BILLING_RAZORPAY_TEST_OPERATIONAL_GATES_VERIFIED=true` and `BILLING_RAZORPAY_TEST_OPERATIONAL_APPROVAL_REF` for the environment's backup, migration, deployment, monitoring and recovery gates.
- Commercial decisions and durable references for intervals, subscription term, trial, renewal/recovery, cancellation, tax, invoices and plan changes; these remain fail-closed when missing.

The configuration status can establish local presence and structural validity only. It does not establish credential validity, public webhook reachability, provider plan existence, or payment success. Those require the separately authorized actions and external evidence above. Live Mode remains disabled; no actual configuration has been activated by this implementation.

**Phase 44 decision:** local manual controls and focused synthetic activation/deactivation are implemented and verified. Full browser regression is **PARTIAL** because of one intermittent Procurement failure. External Razorpay Test Mode is **NOT CONFIGURED / NOT VERIFIED** and no external calls were authorized or made. Customer checkout remains unavailable until the approvals and configuration above are supplied. Production remains **NO-GO** pending commercial decisions, external provider/webhook evidence, release operations evidence, and release-owner sign-off.

## Phase 45 — first controlled Razorpay Test Mode verification gate (2026-10-30)

### Step 1 result: blocked before external action

Inspected [`COMMERCIAL_DECISIONS_REQUIRED.md`](../billing/COMMERCIAL_DECISIONS_REQUIRED.md). Its approval sheet states all values are **PENDING** and explicitly disallows inference from draft prices, UI copy, prior proposals, synthetic fixtures or provider plan names. No approval owner/date/durable reference or approved value is recorded for the required decisions. The gate therefore stops here; subsequent configuration and provider-operation steps were not run.

Missing commercial decisions:

- **BASIC monthly, BASIC annual, BUSINESS monthly and BUSINESS annual:** exact amount/currency, tax basis, effective date, approved `PlanPrice` version and matching Test Mode Plan ID, each with owner/date/durable approval reference.
- **Billing intervals and subscription term:** approved offered intervals, monthly/annual cycle counts, annual discount/rounding, and end-of-term behavior.
- **Checkout and entitlement activation:** explicit approved checkout policy and BASIC→SILVER / BUSINESS→GOLD mappings, legacy-tenant treatment, and entitlement bridge authorization with durable references.
- **Tax/GST and invoices:** price tax treatment, classification/rate source, place-of-supply and CGST/SGST/IGST rules, compliance reference, legal issuer, invoice authority/numbering/retention and credit-note/refund linkage.
- **Renewal/recovery:** provider/application retry timing, grace period, entitlement restrictions, customer recovery path and notifications.
- **Cancellation/reactivation:** effective timing, reactivation window and retention/export/deletion behavior; related refund eligibility, roles, timing, tax and credit-note treatment is also pending.
- **Trial:** enablement, eligibility, duration, one-trial rule, payment-method requirement, abuse controls and expiry behavior.
- **Plan changes:** timing, proration/credit/refund, eligibility/customer authorization and over-quota handling.

### External-action boundary and status

No Test Mode secret store or isolated external environment was inspected. No credential presence or validity, provider Plan ID match, webhook secret/HTTPS ownership, worker health, or environment operational gate is claimed as verified in this phase. No credentials were printed, no Razorpay API/Dashboard call was made, no provider plan was created or changed, and no checkout, payment, callback, webhook, subscription or entitlement mutation was attempted. There is no external approval reference available to authorize credential verification or checkout.

The existing local controls remain fail-closed. Once commercial owners record the missing approvals, Test Mode configuration must be checked through the separate isolated secret-injection path. Credential/plan verification and the one synthetic checkout each require their own explicit operator authorization; approval of one must not be treated as authorization for the other. Live Mode stays disabled. No production deployment, shared database change or SMTP delivery occurred.

**Phase 45 decision:** external Test Mode verification is **BLOCKED at the commercial approval gate**; no external operation was executed. Production remains **NO-GO**. Resume at Step 1 after the durable commercial decisions and approval references are recorded.

## Phase 44 follow-up — final stabilization (2026-10-30)

### Procurement browser failure investigation

The quotation failure was a Playwright readiness race. The test waited for the selected filename, which is shown immediately by the upload placeholder. The actual upload and server-side quotation-document link/validation continue asynchronously, and the submit button stays disabled until they complete. The test now waits for the submit button to become enabled before clicking; no sleep or global timeout was added. This confirmed a test synchronization issue, not a quotation workflow defect. The focused Procurement workflow and full guarded run both passed after the correction.

The initial rerun then exposed a separate route-smoke timing assumption: a nonexistent vendor edit route intentionally redirects to the Vendors directory after the API confirms the record is missing. The test sampled during that transition. It now waits for the documented directory URL and heading. Focused route smoke passed **8/8**.

### Final verification evidence

| Check | Result | Exit / notes |
|---|---:|---|
| First full guarded Chromium run after Procurement fix | **53 passed, 1 failed, 2 skipped** | 1; only the nonexistent-vendor route transition timing described above failed. |
| Disposable backend startup attempt | No browser tests started | Failed loopback health readiness within 45 seconds; services/database were stopped/cleaned and the guarded runner was retried unchanged. |
| Focused authenticated route smoke after correction | **8 passed, 0 failed, 0 skipped** | 0; all Buyer, Vendor, Iravya Vendor and Platform Admin route batches completed. |
| Final full guarded Chromium suite | **54 passed, 0 failed, 2 skipped** | 0; Procurement quotation-submit and route-smoke scenarios passed. Two scenarios skipped in earlier stages were exercised by the production-bundle stage. |
| Focused Test Mode browser flow | **8 passed, 0 failed, 1 skipped** | 0; authenticated prerequisites and synthetic enable/disable persistence/audit flow passed. |
| Full disposable backend suite | **260 passed, 0 failed, 0 skipped** | 0; disposable PostgreSQL only, cluster stopped cleanly. |
| Backend typecheck and production build | Passed | Both exit 0. |
| Prisma validation | Passed | Exit 0. |
| Migration safety audit | **3 passed, 0 failed, 0 skipped** | 0. |
| Isolation policy suite | **5 passed, 0 failed, 0 skipped** | 0. |
| Frontend lint and production build | Passed | Both exit 0. |
| Guarded browser runner syntax | Passed | `node --check` exit 0. |
| `git diff --check` | Failed on whitespace | Exit 2; findings are trailing whitespace in already-dirty generated Prisma client diffs. Those files were not modified to address whitespace. |

The final browser run used the approved guarded runner, a disposable PostgreSQL database on loopback (`bidmi_test_db3eed0266fb4fc3` at `127.0.0.1:51861`), and 91 migrations. The runner stopped the database and services after the run. The backend suite used a separate disposable database (`bidmi_test_92b01427544d42e8` at `127.0.0.1:53403`) and also stopped its cluster. Neither `bidmi_dev` nor production was targeted. Test logs are retained under `frontend/test-results-phase44-*.log`; failure traces/screenshots are in the timestamped `frontend/test-results/phase44-*` directories.

Billing browser checks confirmed status-only configuration inspection, actionable missing-approval gates, plan mapping validation, duplicate/malformed Plan ID rejection, role denial for Buyer/Vendor, manual enable confirmation and server-side approval rejection, disable persistence/audit after refresh, and continued separation of Core plan access from legacy Procurement access. Secret-redaction checks passed. The synthetic Test Mode activation used fake test fixtures and verified enable/disable audit persistence; no Razorpay browser/network request was made. Existing backend webhook lifecycle tests passed; the manual checkout gate does not turn off callback or webhook reconciliation. This does not represent a separately delivered provider webhook.

### Readiness decision

The Procurement regression is resolved and the required final guarded browser run is green. Local implementation/regression status is **PASS**. No actual Razorpay Test Mode credentials were loaded or verified, no provider plan was fetched, no webhook delivery or payment was performed, and no subscription was activated from an external provider event. The required finance/commercial approvals, approved price mappings, provider credentials and Plan IDs, webhook ownership/signature evidence, operational release gates, and explicit external-test authorization remain outstanding. Checkout remains fail-closed, Live Mode remains disabled, and production remains **NO-GO**.

## Phase 50 — simplified Procurement and Razorpay subscription audit (2026-11-02)

### Scope and current decision

Inspected the current billing module, provider adapter and signature/webhook boundary, checkout verification and durable webhook processing, entitlement projection, plan pricing and Platform Admin Test Mode controls, trial lifecycle, Buyer Billing UI, and simplified Procurement pricing/PO screens and guarded E2E cases. The working tree already contained extensive user changes before this phase; no unrelated changes were reverted. No database, production service, Razorpay account, or secret store was accessed. No external provider operation was authorized or attempted. No code defect was confirmed during source review, so no application code was changed.

| Gate | Phase 50 verdict | Evidence and limit |
|---|---|---|
| Simplified Iravya Procurement pricing | **Implemented; current automated rerun blocked** | Platform Admin item controls expose fulfilment Vendor, private Vendor unit cost, approved Buyer unit price, and GST treatment. Existing guarded Playwright coverage saves values, reloads and checks Vendor/cost/selling-price persistence; Buyer response redacts Vendor cost; offer selection creates Vendor-specific PO and asserts stored line prices and totals. The suite also checks existing PO approval, issue, PDF email and vendor ownership. No Phase 50 browser run could be started. |
| Plan create/edit/publish and draft pricing | **Implemented locally; external commercial approval missing** | Existing Platform plan screens and admin APIs manage plan metadata/publication and submit price drafts for review. Drafts are explicitly unapproved/non-chargeable; no flow here fabricates approval or a provider plan. Current DB and operator approvals were not inspected. |
| Buyer registration, plan selection, checkout initiation | **Implemented, fail-closed** | Registration and public plan selection exist. Checkout derives tenant from authenticated Buyer Admin, resolves approved price/provider identifiers on the server, requires cycle-count policy and separate Test Mode/entitlement gates, persists a pending subscription before provider creation, and returns no entitlement. No live checkout was run. |
| Monthly/annual Plan IDs and cycle counts | **Implemented validation; current mappings unverified** | Four required BASIC/BUSINESS × monthly/annual mappings are checked against local approved prices; operator provider verification fetches provider plans and checks ID, amount, currency, period and interval. Approved real values and provider mappings were unavailable in this audit. |
| Subscription signature and provider verification | **Implemented; synthetic-tested historically, not externally verified** | Checkout callback verifies HMAC signature, tenant-owned pending subscription, fetched provider subscription/payment IDs, amount/currency and recognized statuses. Paid entitlement additionally requires captured payment evidence for the active billing period and approved activation policy. Razorpay Test Mode was not contacted. |
| Webhook signature, durability, replay | **Implemented; synthetic-tested historically, external delivery unverified** | Route captures raw JSON bytes before the global parser, validates timing-safe HMAC against current/eligible previous secret, requires event ID, durably inserts before acknowledgement, deduplicates event ID, leases/retries inbox work, re-fetches provider subscription/payment, and applies writes transactionally. No owned HTTPS endpoint or signed external event was verified. |
| Activation and Buyer entitlement | **Implemented with fail-closed policy** | Authenticated subscription state alone does not grant paid access: the effective plan resolver requires a current policy-approved subscription and matching successful payment; trial access has separate approval/expiry checks. Entitlement plan assignment is separately guarded by payment, price, tenant, period and approval evidence. Legacy Procurement entitlement is a separate path. |
| Duplicate payment/event idempotency | **Implemented locally** | Unique provider event/payment references, status merge rules, transition idempotency and transactional inbox processing are present. Existing local tests cover replay paths, but could not be rerun in this environment today. |
| Renewal, payment failure, past-due, cancellation | **Partial / policy-gated** | Provider lifecycle events update renewal/payment state; past-due recovery requires captured renewal payment and approved recovery policy. Cancellation calls provider and records only matching provider confirmation. Manual payment recovery, payment-method update and cancellation undo remain unavailable. External lifecycle was not verified. |
| Trial eligibility, expiry, duplicate prevention | **Implemented but blocked pending approved policy** | Trial service requires approved trial and entitlement policy. Repository restricts enrollment to eligible onboarding tenants, serializes per-organization attempts and enforces the configured organization trial count. Expiry worker records lifecycle transition; no real trial policy or enrollment was verified. |
| Upgrade/downgrade | **Review request only; provider execution missing** | Buyer request and Platform Admin review persist audited decisions. Approval is explicitly review-only; no Razorpay plan update or entitlement change occurs. |
| Tenant/role/replay/secrets | **Implemented controls; coverage not exhaustive** | Billing APIs enforce Buyer Admin or MFA-protected Platform Admin roles and derive tenant from auth context. Webhook is machine-authenticated by signature. Provider secrets are server-side and status views redact them; rate limits, bounded bodies, safe errors and durable replay protections exist. Every endpoint/role combination was not rerun this phase. |
| Razorpay Test Mode readiness | **NOT READY / NOT VERIFIED; external operations stopped** | Latest checked configuration source is the blank template with provider disabled and approval gates false. The existing Platform Admin Billing → Razorpay Test Mode status control is the appropriate operator check, but this phase did not inspect runtime secret-store state or its authenticated screen. Prior Phase 45/44 evidence records pending commercial decisions and no external provider evidence. |
| Production | **NO-GO** | Commercial, external provider/webhook, target-specific migration, backup/restore, deployment monitoring, secret rotation, release evidence and owner sign-off gates remain open per existing report. |

### Defects and scope decisions

- **Confirmed code defects fixed:** none. Source review did not establish a defect warranting a code change. In particular, enforced organizations resolve effective plan access from the validated subscription projection, not blindly from `Organization.planId`; expired/unapproved trials therefore do not receive that paid entitlement through the resolver. Checkout verification records authoritative provider payment state, while the entitlement path independently requires successful captured payment evidence. Neither concern justified a speculative patch.
- **Procurement:** retain the simple per-item Vendor, private cost, approved Buyer price workflow. No Internal Vendor Quotations & Evaluation or sourcing workflow was added. Existing PO approval, issue, PDF email and Buyer-side cost redaction are covered by the prior guarded suite. Partial delivery/receipt tracking was not expanded.
- **Approved prices and legacy access:** no price, policy or commercial approval was inferred. No legacy access migration or shared data change was performed.
- **External actions:** no Test Mode checkout, plan fetch, payment, webhook, subscription, synthetic Buyer creation or cleanup ran. Live Mode remains disabled.

### Phase 50 verification attempt and exact outcomes

| Check | Phase 50 outcome | Exit / evidence |
|---|---|---|
| `npm test -- --file src/modules/billing/services/checkout-verification.service.test.mts` | Did not start | **1**; the installed npm shim references missing `C:\Users\tejas\AppData\Roaming\npm\node_modules\npm\bin\npm-cli.js`. |
| `node test/run-fresh-isolated-tests.mjs --file src/modules/billing/services/checkout-verification.service.test.mts` | Disposable PostgreSQL initialized; server did not start | **1**; Windows sandbox rejected restricted-token creation (`pg_ctl` error code 87/3). Runner stopped before migrations/tests and cleaned its temporary fixture. No shared DB was targeted. |
| `node --import tsx --test` for focused pure billing tests | Tests did not load | **1**; `tsx` temporary-directory initialization failed at `uv_os_get_passwd returned ENOMEM`; 0 assertions ran. |
| Full backend/frontend suites, migration tests, typecheck/lint/build, guarded Chromium | Not run in Phase 50 | No current-phase result. Existing Phase 44 evidence above is historical and is not represented as a Phase 50 rerun. |
| Source-based review | Completed | The inspected paths and existing assertions are summarized in the Phase 50 functionality matrix. |

### Exact external blockers

The existing Platform Admin controls and configuration preflight require: a separately isolated environment scope; Test Mode-only key ID and secret in the approved secret store; four approved database price versions and matching provider Plan IDs/cycles; commercial decisions and references for pricing, tax/invoices, trial, renewal/recovery, cancellation and entitlements; Test Mode and activation approvals; secure webhook secret, enabled ingress and approved owned HTTPS routing evidence; operational backup/migration/deployment/monitoring/recovery evidence; independent external-verification authorization; and separate explicit authorization for the synthetic checkout. The checked template contains blank secrets and disabled gates. Presence/validity in any external secret store was not inspected, so it is **unknown**, not presumed absent or ready. Test Mode and checkout gates remain fail-closed. Do not use development credentials as evidence.

**Phase 50 decision:** simplified Procurement pricing remains in place and prior guarded local evidence covers persistence, privacy and PO behavior; this phase’s automated rerun is **BLOCKED by local test runtime restrictions**. Subscription functionality is implemented to varying, explicitly gated degrees shown above; no confirmed defect was patched. External Razorpay Test Mode remains **NOT READY / NOT VERIFIED**, and no external operation was run. Production remains **NO-GO**. Local tests, external Test Mode and production are separate decisions; only the source review completed in Phase 50.

## Phase 50B — test execution restored and Test Mode gate checked (2026-11-02)

### Test execution environment

- **npm:** PowerShell resolves `npm.ps1` first; its prefix lookup selected the broken Roaming npm shim and failed to load its `npm-cli.js`. The installed `C:\Program Files\nodejs\npm.cmd` works (`npm --version` **11.19.0**). Running the installed CLI directly through `node C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js` also works. No reinstall or machine-wide shim edit was made.
- **PostgreSQL:** the sandboxed process reproduced the restricted-token errors. The approved host-side test boundary allowed the repository’s guarded runner to start PostgreSQL. Each run used a fresh uniquely named high-port loopback cluster, unique database, verified system identifier/instance marker, 96 checked-in migrations, and cleanup. The backend and browser runners block shared/destructive database operations; no shared database was targeted.
- **tsx:** ordinary sandboxed runs reproduced `uv_os_get_passwd returned ENOMEM`; host-side guarded runs initialized tsx normally. No application or test code was changed to mask the issue.
- **Procurement UI:** unchanged in Phase 50B.

### Fresh verification results

| Check | Result | Exit |
|---|---:|---:|
| Focused checkout verification, fresh disposable PostgreSQL | 6 passed, 0 failed, 0 skipped; 96 migrations applied and cluster stopped | 0 |
| Focused unit batch: commercial policy, entitlement access, state machine, Razorpay adapter/signatures/webhook, activation, cancellation, lifecycle, trial, Platform authorization and Test Mode controls | 56 tests passed; one test file failed during module startup because `plan-pricing.service.test.mts` imported Prisma without `DATABASE_URL` | 1 |
| Platform plan-pricing service, rerun in guarded disposable PostgreSQL | 3 passed, 0 failed, 0 skipped | 0 |
| Full backend suite via working npm CLI and guarded runner | **267 passed, 0 failed, 0 skipped**; all 96 migrations applied to disposable PostgreSQL and server stopped | 0 |
| Guarded Chromium full run | **54 passed, 8 failed, 2 skipped** | 1 |
| Focused guarded Platform plan-management rerun with fresh identities | 8 passed, 0 failed, 1 production-only skip (7 authenticated-local + 1 plan-management) | 0 |
| Focused guarded Test Mode enable/disable rerun with fresh identities | 8 passed, 0 failed, 1 production-only skip (7 authenticated-local + 1 synthetic activation/disable) | 0 |
| Backend TypeScript | `npm run typecheck` passed | 0 |
| Backend production build | `npm run build:production` passed | 0 |
| Prisma validation | Passed | 0 |
| Migration safety | 3 passed, 0 failed, 0 skipped | 0 |
| Isolation policy | 5 passed, 0 failed, 0 skipped | 0 |
| Release-gate policy | 6 passed, 0 failed, 0 skipped | 0 |
| Frontend lint / production build | Both passed | 0 / 0 |
| Read-only release-config preflight for current process environment | Not ready; missing configuration evidence returned as statuses only; it contacted no provider | 1, expected fail-closed result |

The full Chromium failures break down as follows: authenticated Platform Admin route smoke left the root empty once (7 pass, 1 fail); authenticated Buyer Billing management was 5 pass / 5 fail, with later 401s and a timed-out page navigation from stale synthetic sessions; Platform plan management failed once on a Buyer-role check receiving 401; and the full-run synthetic Test Mode activation had one detached-tab timeout. The focused fresh-session reruns then passed Platform plan management and manual Test Mode enable/disable. Buyer Billing’s first 4 cases in the full run and fresh authenticated Buyer Billing access passed; the remaining full-run Buyer Billing cases did not get a fresh-session rerun in this phase. The production bundle cases passed **2/2**, covering both production-only skips. Procurement groups passed: Buyer RFQ UI **1/1**, Procurement workflow **5/5**, Iravya PO **2/2**, mixed Vendor/PO lifecycle **3/3**, and public pricing/plan selection **2/2**. Vendor portal passed **19/20**, with its production-only skip passed separately. No Procurement UI change was made.

### Current Test Mode readiness (status-only)

The preflight and environment-presence inspection read only the current process environment and emitted no credential values. The Platform Admin manual controls were exercised with synthetic disposable approvals only; no live operator database, external secret store, or provider account was connected during this task.

| Readiness item | Current evidence/status |
|---|---|
| Test Mode selected | **Missing** in current process environment. An isolated deployment’s actual selection is **unknown**. |
| Live Mode disabled | **Valid** in current process environment (`BILLING_LIVE_MODE_AUTHORIZED` is not set/true). No Live Mode operation was run. |
| Test credentials | **Absent from current process environment** (`RAZORPAY_KEY_ID`, key secret and webhook secret are unset). Separate secret-store presence/validity is **unknown**. Development credentials were not used as evidence. |
| Four approved price mappings | **Missing** in current process policy; BASIC monthly/annual and BUSINESS monthly/annual are each reported missing by status-only preflight. Actual isolated runtime DB mappings were not inspected. |
| Provider Plan ID match / cycle counts | **Unverified**; no provider request or provider plan fetch occurred. Monthly/annual commercial cycle approvals are missing from current process policy. |
| Commercial policy approval references | **Missing** in current process policy, including prices/intervals, subscription term, trial, renewal/recovery, cancellation, tax/invoice, plan changes and entitlement activation. The operator approval record store was not connected. |
| Webhook secret / owned HTTPS destination | **Absent** from current process environment; ingress and HTTPS approval flags/references are not present. Actual deployed secret/destination ownership is **unknown**. |
| Entitlement activation approval | **Missing** in current process policy; entitlement bridge disabled there. |
| Checkout enablement | **Disabled/missing** in current process environment. Synthetic manual enable/disable persistence and audit passed in the disposable control test; real deployment setting is **unknown**. |
| External Test Mode authorization | **Missing** in current process environment. No provider verification or checkout authorization was present for this task. |

The test-only Platform UI proved that status inspection is read-only, failed readiness keeps enable/verify actions gated, and a synthetic audited disable persists after refresh. Those fixtures are explicitly synthetic and are not approvals, prices, provider credentials, or evidence of actual Test Mode readiness.

### Inputs for the first external Test Mode checkout

An authorized operator must supply and record all of the following before any provider request:

1. **Commercial approval record:** approved amount, INR currency, tax basis, effective date/version, and durable owner/date/reference for BASIC monthly, BASIC annual, BUSINESS monthly and BUSINESS annual. Record monthly/annual intervals and provider cycle counts, annual term/discount/rounding, tax/GST and invoice treatment, and cancellation/refund/renewal/recovery policy.
2. **Trial and access decisions:** trial enablement/eligibility/duration/limit/payment-method/expiry policy; explicit BASIC→SILVER and BUSINESS→GOLD entitlement mapping and treatment of legacy organizations; approved entitlement-bridge reference. State the approved grace/retry and restriction behavior.
3. **Plan changes:** approved effective timing, proration, over-quota handling, and customer authorization policy. Platform “approve for review” alone is not a provider plan change.
4. **Isolated Test Mode environment:** deployment-specific `BILLING_CONTROL_ENVIRONMENT`; Test Mode key ID and key secret in the approved isolated secret store; Live Mode authorization off. Do not use development credentials.
5. **Provider plans:** four Razorpay Test Mode Plan IDs matching the approved database price versions, amounts, INR currency, monthly/yearly periods and approved cycle counts. Supply approval references and authorize the separate read-only provider plan verification.
6. **Webhook setup:** approved webhook signing secret in the secret store, the owned HTTPS endpoint and routing/ownership evidence, enabled ingress, monitoring, and durable approval reference.
7. **Operational evidence and authorizations:** approved backup/migration/deployment/monitoring/recovery evidence; separate Test Mode activation approval; explicit external-verification authorization; then separate explicit authorization for one synthetic Buyer checkout and approved failure/cancellation scenarios.

After these are supplied, use Platform Admin Billing → Razorpay Test Mode status-only checks, then authorized read-only provider verification. Only after that gate passes should an operator manually enable checkout and authorize the synthetic payment/webhook lifecycle. Disable new checkout and safely clean up the synthetic account after evidence capture. None of these external steps occurred in Phase 50B.

### Phase 50B decisions

- **LOCAL:** disposable PostgreSQL test execution is restored; full backend suite and static checks pass. Full Chromium is **PARTIAL / NOT GREEN** because of 8 failures, while focused fresh-session plan management and Test Mode controls pass. Procurement browser verification passes and its UI is unchanged.
- **RAZORPAY TEST MODE:** **NO-GO / NOT READY / NOT VERIFIED.** Required runtime credentials, approvals, provider mappings, webhook evidence and separate authorizations were not supplied or independently inspected. Checkout remains fail-closed; no Razorpay calls, plans, payments or webhooks were created or sent.
- **PRODUCTION:** **NO-GO.** Test Mode readiness is a separate gate; existing production migration, environment, backup/restore, monitoring, SMTP and release-owner evidence remains outstanding.
