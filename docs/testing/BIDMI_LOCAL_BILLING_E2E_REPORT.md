# BID MI Local Billing E2E Verification

**Verification date:** 2026-11-04
**Scope:** Application-level subscription billing with disposable PostgreSQL, synthetic Buyer identities, test-only billing/tax fixtures, a deterministic loopback Razorpay fake, and fake email transport.

No Razorpay, staging, public tunnel, shared/development/production database, real credentials, customer payment, or SMTP was contacted.

## Verdicts

- **Six-plan local checkout-to-invoice:** PASS under synthetic policy.
- **Local lifecycle:** PARTIAL. The prior 10/10 matrix remains historical. Renewal, period-end cancellation, completion, and wrong-merchant rejection now pass focused isolated Buyer/API tests. Successful trial-to-paid conversion remains BLOCKED by missing approved policy; fail-closed behavior passes.
- **Guarded Chromium:** 66 passed, 0 failed, 2 intentional skips; both skips passed in the separate production-bundle run (2/2).
- **Razorpay Test Mode:** NO-GO. External provider evidence and commercial/tax approvals are missing.
- **Production:** NO-GO. Commercial/tax, provider, server and operational evidence remain outstanding.

## Feature-to-test coverage

| Workflow/control | Status | Evidence and limits |
|---|---|---|
| Test-only provider isolation | PASS | Guarded test execution, disposable database identity, loopback fake and blocked external networking. Existing release gates unchanged. |
| Fresh database/migrations | PASS | Full backend and local browser runners used disposable PostgreSQL; all 101 migrations applied. |
| BASIC Monthly | PASS | ₹11,800 / 1,180,000 paise. Checkout, captured payment, signed webhook, entitlement, invoice, Buyer PDF download and hash passed. |
| BASIC Yearly | PASS | ₹1,41,600 / 14,160,000 paise. Persisted payment, invoice and PDF hash passed. |
| BUSINESS Monthly | PASS | ₹23,600 / 2,360,000 paise. Persisted payment, invoice and PDF hash passed. |
| BUSINESS Yearly | PASS | ₹2,83,200 / 28,320,000 paise. Persisted payment, invoice and PDF hash passed. |
| ENTERPRISE Monthly | PASS | ₹35,400 / 3,540,000 paise. Persisted payment, invoice and PDF hash passed. |
| ENTERPRISE Yearly | PASS | ₹4,24,800 / 42,480,000 paise. Persisted payment, invoice and PDF hash passed. |
| Invoice and tax snapshot | PASS (synthetic only) | Base, test tax and gross reconciled; fake provider amount remained gross without double GST. PDF plan/tax/total assertions and stored/downloaded SHA-256 passed. No legal tax conclusion implied. |
| Replay and activation email | PASS | Webhook replay left one payment, invoice and activation outbox row per plan. |
| Failed payment/retry state | PASS (Buyer E2E + DB) | Failed payment and duplicate signed payment.failed event posted through actual HTTP route. Buyer saw Payment failed; persisted PAST_DUE/FAILED, no paid access, invoice or activation email. Retrying paid checkout was not exercised. |
| Cancellation | PASS (Buyer E2E) | BASIC Monthly Buyer requested period-end cancellation; scheduled state persisted and access remained active to period end. Immediate cancellation not tested. |
| Tenant/invoice authorization | PASS (Buyer E2E) | Foreign organization and random invoice download IDs returned 404 for each plan. Owning Buyer downloaded stored PDF; response exposed no private path. |
| 30-day card-free trial | PASS (Buyer E2E + controlled job) | Trial persisted; checkout conversion attempt returned 409 without new provider request/payment; controlled expiry persisted EXPIRED, removed paid access, denied repeat enrollment and did not charge. No approved paid conversion was tested. |
| Renewal | PASS (focused Buyer E2E) | BASIC Monthly second captured charge advanced the persisted period, created the second invoice, retained paid access and stayed idempotent after signed webhook replay. Outbox contained one renewal notice per distinct charged period. |
| Subscription completion | PASS (focused Buyer E2E) | Signed subscription.completed passed the real route, durable inbox and worker; Buyer Billing showed EXPIRED, paid access was false, and no additional payment or invoice appeared. |
| Provider/tenant mismatch | PASS locally; external identity NOT VERIFIED | Signed wrong-account webhook rejected before inbox persistence; provider customer tenant-collision, wrong plan/amount, cross-tenant invoice denial and Test-vs-Live configuration guards passed local tests. No actual Razorpay merchant was contacted or verified. |
| Ten webhook events | PASS (focused PostgreSQL integration) | All ten were signed and posted through actual route, durable inbox and worker. Duplicate/out-of-order, equal timestamps and provider-fetch retry/recovery were covered. |
| Refunds/credit notes | BLOCKED / NOT TESTED | Issuer/tax adjustment policy is unapproved; no authoritative adjustment created. |

## Defects found and fixes

1. **Failed payment status was hidden in Buyer Billing.** It now shows a clear Payment failed state for persisted PAST_DUE/FAILED. Verified after signed event and reload.
2. **Existing subscription/trial checkout conflict leaked as HTTP 500.** Repository conflicts now map to HTTP 409 before provider calls; backend and browser checks passed.
3. **Trial expiry fixture advanced time far enough to expire unrelated synthetic trials.** It now moves only the target test row to the controlled expiry boundary and invokes the real job with controlled time.
4. **Shared fake-provider tests counted the earlier failed checkout as trial leakage.** Assertions now compare provider counts against a pre-case baseline.
5. **Earlier local matrix runner totals double-counted an aggregate and omitted individual plan cases.** That historical runner was corrected and its recorded matrix was 10 passed, 0 failed, 0 skipped. The later BASIC and BUSINESS lifecycle runs are separately recorded below (5/5 each); do not add them to or substitute them for the historical matrix.
6. Initial trial failures were test-fixture assertion problems (prior fake subscription counted; two due disposable trials processed). Both were corrected; the final matrix passed.

## Commands and exact results

| Command/check | Result |
|---|---|
| Backend full regression: npm test | Exit 0; 306 passed, 0 failed, 0 skipped; disposable PostgreSQL; 101/101 migrations. |
| Full guarded Chromium: node test/run-phase31-authenticated-browser.mjs | Exit 0; 66 passed, 0 failed, 2 intentional skips. |
| Dedicated production-bundle selectors | Exit 0; 2 passed, 0 failed, 0 skipped. |
| Earlier six-plan local matrix (historical): PowerShell $env:BIDMI_PHASE31_ONLY_GROUP='local-billing-e2e'; node test/run-phase31-authenticated-browser.mjs | Historical exit 0; 10 passed, 0 failed, 0 skipped. Final lifecycle-specific BASIC and BUSINESS reruns are listed in the acceptance section below. |
| Backend typecheck: npm run typecheck | Exit 0. |
| Prisma: npx prisma validate | Exit 0; schema valid; validation only. |
| Frontend lint: npm run lint | Exit 0. |
| New billing browser specs: npx eslint e2e/local-billing-e2e.spec.js e2e/local-billing-lifecycle.spec.js e2e/local-billing-trial.spec.js e2e/local-billing-trial-expired.spec.js | Exit 0. |
| Backend build: npm run build | Exit 0. |
| Frontend build: RAYON_NUM_THREADS=1 npm run build | Exit 0. |
| Migration safety | Exit 0; 3/3 passed. |
| Isolation policy | Exit 0; 5/5 passed. |
| Release-gate policy | Exit 0; 6/6 passed. |
| Focused HTTP webhook/inbox/worker integration | Previously recorded: 16/16 passed, all ten events. |
| Synthetic provider guard | Previously recorded: 2/2 passed. |

Latest screenshots and downloaded synthetic PDFs are under frontend/test-results/phase44-2026-11-04T06-37-20.160Z/local-billing-e2e/ (one screenshot and PDF per plan). These are test artifacts, not customer invoices.

## Remaining gaps and release decision

- Successful approved trial-to-paid conversion remains untested and blocked pending the explicit commercial policy. The local fail-closed conversion request returned 409 and created no provider subscription or payment.
- Obtain commercial/tax approvals for prices, trial, jurisdiction, issuer, numbering/retention, refund/credit-note and renewal/cancellation rules.
- Independently verify the six Razorpay plans, merchant Test Mode account and webhook delivery only under explicit external-test authorization.
- Verify staging/server revision, secret/private storage, workers, monitoring, backup/restore and emergency disable procedure.

**Local core checkout-to-invoice:** PASS.
**Local lifecycle acceptance:** PARTIAL (renewal, cancellation cutoff, completion and account isolation verified; paid trial conversion remains policy-blocked).
**External Razorpay Test Mode:** NO-GO.
**Production:** NO-GO.



## Final Local Billing Lifecycle Acceptance — 2026-11-04

### New results

| Scenario | Result | Evidence |
|---|---|---|
| Renewal and replay | PASS | BASIC Monthly charged a second synthetic payment via the fake provider; signed `subscription.charged` reached the real HTTP route and worker. Payment count became 2, period start/end advanced, invoice count became 2 at the same gross amount, paid access stayed active, and replay returned HTTP 200 without another payment, invoice, or outbox entry. Buyer Billing showed the updated period and both invoices. |
| Period-end cancellation | PASS (controlled provider cutoff) | Buyer requested cancellation and first saw scheduled cancellation with paid access; a signed provider `subscription.cancelled` event timestamped after the persisted cutoff transitioned the subscription to CANCELED, removed paid access, and updated Buyer Billing. No 30-day wall-clock wait was used. |
| Completion and expiry | PASS | BUSINESS Monthly signed `subscription.completed` was acknowledged, persisted, and processed; Buyer Billing displayed EXPIRED and no paid access. Payment and invoice totals remained unchanged. |
| Wrong merchant account | PASS | A webhook with a valid local HMAC but a different `account_id` returned HTTP 400 and was absent from the durable inbox. Correct-account events continued through normal processing. |
| Wrong customer/tenant, plan, amount and environment | PASS locally | PostgreSQL integration covered a provider customer already mapped to another tenant, wrong plan and captured amount quarantine, and cross-tenant provider subscription ownership. Configuration tests reject Live Mode webhook ingress; provider Test Mode configuration requires Test Mode credentials. Buyer foreign invoice download returned 404. No external merchant/environment was accessed. |
| Trial conversion | BLOCKED by policy; fail-closed PASS | No paid trial conversion policy is approved. The Buyer checkout attempt returned HTTP 409; provider subscription/payment counts did not change. Persisted 30-day trial expiry and no-auto-charge behavior continue to pass under controlled time. |

### Defect fixed

Webhook signature verification previously authenticated the raw payload but did not bind its `account_id` to the configured Razorpay merchant. Webhook ingress now requires a syntactically valid `RAZORPAY_ACCOUNT_ID` at startup and rejects missing or mismatched payload account IDs before durable inbox persistence. This does not verify an external merchant: operators must supply the expected account identifier from authorized Test Mode evidence. Live Mode remains rejected by runtime policy.

### Final verification evidence

| Command/check | Final result |
|---|---|
| Focused webhook router/runtime: `node --import tsx --test src/modules/billing/providers/razorpay/webhook-router.test.mts src/modules/billing/providers/razorpay/webhook-runtime.test.mts` | Exit 0; 6 passed, 0 failed, 0 skipped. Includes correct-account acceptance, signed wrong-account rejection before persistence, missing account config and Live Mode rejection. |
| Disposable PostgreSQL durable-inbox integration: `node test/run-fresh-isolated-tests.mjs --file src/modules/billing/integration/phase2b-durable-inbox.test.mts` | Final exit 0; 16 passed, 0 failed, 0 skipped; all ten configured webhook events traversed HTTP, inbox and worker. First run was 15/16 because that test matrix constructed payloads without `account_id`; fixture corrected, final rerun passed. |
| BASIC Monthly local Buyer lifecycle: `BIDMI_PHASE31_ONLY_GROUP=local-billing-e2e; BIDMI_LOCAL_BILLING_ONLY_PLAN='BASIC MONTH'; node test/run-phase31-authenticated-browser.mjs` | Final post-gate exit 0; runner 5 passed, 0 failed, 0 skipped. Includes renewal/replay, period update, second invoice, scheduled cancellation/cutoff, wrong-account non-persistence, failed-payment case, trial fail-closed/expiry. |
| BUSINESS Monthly local Buyer completion: `BIDMI_PHASE31_ONLY_GROUP=local-billing-e2e; BIDMI_LOCAL_BILLING_ONLY_PLAN='BUSINESS MONTH'; node test/run-phase31-authenticated-browser.mjs` | Final post-gate exit 0; runner 5 passed, 0 failed, 0 skipped. Includes Buyer-visible EXPIRED state after completion plus common failure/trial checks. |
| Full backend: `node test/run-fresh-isolated-tests.mjs` | Exit 0; 306 passed, 0 failed, 0 skipped; all 101 migrations applied to fresh disposable PostgreSQL. |
| Full guarded Chromium: `node test/run-phase31-authenticated-browser.mjs` | Exit 0; 66 passed, 0 failed, 2 intentional skips. Dedicated production-bundle selectors passed 2/2. Focused local lifecycle cases are separate from the 66-case shared browser suite. |
| TypeScript, Prisma, frontend lint, targeted new-spec ESLint, backend build, frontend build (`RAYON_NUM_THREADS=1`) | All exit 0. Prisma validation only; no shared database was connected. |

An earlier focused BASIC Monthly attempt exposed a test-only variable-scope error and the runner’s stale one-invoice expectation; both assertions were corrected. The final post-account-gate BASIC and BUSINESS runs passed. The shared Chromium run logged one Vite WebSocket proxy `ECONNABORTED` while the runner restarted the API between groups; the affected browser groups completed successfully, and this log was not treated as a flaky test failure.

### Files changed for this acceptance

- `backend/src/modules/billing/providers/razorpay/webhook-envelope.mts`
- `backend/src/modules/billing/providers/razorpay/webhook-router.mts`
- `backend/src/modules/billing/providers/razorpay/webhook-runtime.mts`
- `backend/src/modules/billing/providers/razorpay/webhook-router.test.mts`
- `backend/src/modules/billing/providers/razorpay/webhook-runtime.test.mts`
- `backend/src/modules/billing/integration/phase2b-durable-inbox.test.mts`
- `backend/src/modules/billing/integration/injected-webhook-inbox.integration.test.mts`
- `backend/test/run-phase31-authenticated-browser.mjs`
- `frontend/e2e/local-billing-e2e.spec.js`
- `frontend/e2e/local-billing-lifecycle.spec.js`

### Updated verdicts

- **Local synthetic billing lifecycle:** PARTIAL overall because approved paid trial conversion and legal tax/commercial policies are absent; requested fail-closed behavior and listed local payment transitions pass.
- **Razorpay Test Mode:** NO-GO until authorized merchant identity, six plan mappings, approved prices/tax policies, credentials, webhook endpoint/secret and external transaction evidence are verified.
- **Production:** NO-GO. No server, external provider, legal invoice, or operational deployment evidence was collected.

## Complete synthetic acceptance rerun — 2026-11-04

The guarded local billing group was rerun on Windows with a fresh disposable PostgreSQL cluster, synthetic Buyer organizations, deterministic loopback provider and fake email. Command from `backend/`: `$env:BIDMI_PHASE31_ONLY_GROUP='local-billing-e2e'; node test/run-phase31-authenticated-browser.mjs`. **Exit 0; 10 passed, 0 failed, 0 skipped.** The six plan cases each completed application checkout, captured payment, signed webhook, persisted tenant entitlement, billing history, invoice, PDF/hash, and replay checks. BASIC Monthly also covered the renewal path and persisted two payments/two invoices; the other five plans each persisted one payment and one invoice. The failure scenario produced no paid access, invoice, or activation email. Controlled trial expiry reached `EXPIRED` with no automatic charge; conversion remained rejected before provider creation.

Final full regressions from fresh disposable databases:

| Verification | Result |
|---|---|
| Backend suite `node test/run-fresh-isolated-tests.mjs` | **306 passed, 0 failed, 0 skipped; exit 0**; 101 migrations applied. |
| Guarded Chromium `node test/run-phase31-authenticated-browser.mjs` | **66 passed, 0 failed, 2 intentional skips; exit 0**. |
| Production bundle cases | **2 passed, 0 failed, 0 skipped**; they are the two dedicated cases intentionally skipped in the regular Chromium groups. |
| Backend typecheck / Prisma validate / backend build / backend production build | All **exit 0**. |
| Frontend lint / production build (`RAYON_NUM_THREADS=1`) | Both **exit 0**. |
| Migration safety, isolation and release-gate tests | **14 passed, 0 failed; exit 0**. |
| Release preflight | **NO-GO, exit 1**; Live Mode disabled is valid, while Test Mode, commercial/tax/invoice approvals, plan evidence, backup, migration and deployment evidence remain missing. |

The first backend retry in the restricted execution boundary failed at the disposable PostgreSQL loopback connection with `EACCES` (exit 1). The unchanged guarded runner passed when executed through the approved host-side local-test boundary. No fixed port or firewall rule was added. The full guarded browser command also exited 0 with 66/0/2 and separately passed both production-bundle cases. Docker remains blocked because the Linux engine is unavailable; the Compose file was parsed successfully but no container was built or started. These results do not verify external Razorpay or production readiness.
