# Phase 5 Test Report — Single Plan Correction

## Current Phase 5 resumption — 2026-11-08

This status supersedes the earlier point-in-time validation below for the isolated billing price-approval workflow. The earlier section remains as historical evidence for its original scope.

### Implementation and evidence

- Added the Platform Admin price review and provider-link workflow on top of the existing draft/submission flow. Approval/rejection records retain actor, timestamp, reference and audit history; provider linking requires a matching approved policy entry and remains `LINKED_UNVERIFIED` until a separate read-only provider verification succeeds.
- Added migration `20261108120000_allow_approved_unlinked_billing_price` so price approval and provider linking can be distinct steps while keeping Plan ID and effective date paired. It was included in the disposable database's 102-migration replay; no shared or production database was accessed.
- The current API process is recorded against disposable database `bidmi_phase5_ui_fa28b019`, role `bidmi_phase14`, loopback `127.0.0.1:55435`, instance marker `phase14-9234dbdffcb944f991396151bb5df8ca`, system ID `7701228541951836008`. A fresh read-only identity query matched this record before Prisma connected.
- At the initial Phase 7 check, the isolated API loaded six owner-approved commercial price entries. All six local provider mappings were `LINKED_UNVERIFIED`; this was local consistency evidence, not new Razorpay verification. Cycle counts were then pending; see the dated follow-up below for the later owner decision and runtime reload.
- Current local URLs: Buyer/Admin frontend `http://127.0.0.1:5174`; API `http://127.0.0.1:5000`. Fresh HTTP GETs returned 200 for the frontend root and `/api/v1/health`.

### Current verification

| Check | Result |
|---|---|
| Focused Platform Admin billing Playwright workflow | PASS — 1 test passed in the latest recorded focused run; it used the running isolated API and synthetic authenticated states, confirmed all six mappings/amounts/currencies/IDs, audit records, Buyer denial (403), checkout disabled, and no Razorpay network requests. Persisted state made this run resume-safe; previously saved synthetic workflow records were reused where already complete. |
| Backend Platform Billing repository tests | PASS — 4/4. An initial invocation stopped before test discovery because the module requires `DATABASE_URL`; the rerun used an explicitly non-connectable test-only URL and made no DB connection. |
| Backend TypeScript | PASS — `npm run typecheck`, exit 0. |
| Frontend focused ESLint | PASS — changed Playwright helper/spec, exit 0. |
| Prisma Client generation | PASS — Prisma 7.10.1, generated from the reviewed schema. |
| Prisma validation | PASS — schema valid. |
| Migration status | PASS — 102 migrations found, database up to date. Fresh replay of all 102 migrations was recorded earlier in this isolated run. |
| Prisma DB-to-schema diff | PARTIAL / intentionally non-empty. No generated SQL was applied. Schema declarations now match the migration-owned ordinary indexes, FK names, timestamp types and `updatedAt` defaults. The remaining 12 `DROP INDEX` statements target SQL-owned partial unique/GIN indexes absent from the Prisma model; catalog inspection confirmed they exist with their intended definitions. The remaining drop/create pair for `organization_subscriptions_one_current_per_org` is a comparator false positive: PostgreSQL canonicalizes the enum predicate to `status = ANY(ARRAY[...])`, while the Prisma raw predicate uses equivalent `IN (...)`. Preserve the existing database index and do not execute that generated diff. |

### Remaining decisions and limits

- No new Razorpay requests were made in this resumption, honoring the instruction not to repeat completed provider checks. The owner previously reported successful six-plan verification; this resumption did not refresh or create a provider evidence artifact. The local rows remain `LINKED_UNVERIFIED` until the application's independent verification action records evidence.
- Owner cycle-count and expiry approval is still pending; no counts were written into the policy.
- Finance must approve GST applicability/rate/jurisdiction, supplier and customer tax details, invoice issuer/numbering/retention, refunds and credit notes. No tax invoice or refund workflow was enabled.
- The focused browser test is not a full UI regression. No checkout, payment, webhook delivery, staging or production operation was performed.
- **Readiness:** local Platform Admin price approval/linking workflow verified; real Razorpay Test Mode checkout remains **NO-GO**; production remains **NO-GO**.

## Phase 6 — Runtime, mapping provenance and Test Mode readiness — 2026-11-08

### Runtime identity

- The prior service record pointed to dead PIDs on 5000/5174. The guarded local starter reopened the marked disposable cluster and selected the currently available fallback ports: API PID `25896` on `127.0.0.1:51000`; frontend PID `14068` on `127.0.0.1:5173`. The referenced 51011/5188 ports were not this run's processes.
- Fresh GETs returned API health 200 and frontend 200. A live `pg_stat_activity` row matched the API's unique application name.
- Database identity matched `bidmi_phase5_ui_fa28b019 | bidmi_phase14 | 127.0.0.1:55435 | system 7701228541951836008 | phase14-9234dbdffcb944f991396151bb5df8ca`. The marker and process environment were checked before read-only catalog queries. The migration ledger has 102 rows, 102 completed and 0 pending; latest is `20261108120000_allow_approved_unlinked_billing_price`.
- Checkout, webhook ingress, entitlement bridge and Live Mode remain disabled. Startup uses the guarded synthetic Test Mode provider, generated fixture credentials and a network-blocking preload; those credentials are not real Razorpay credentials.

### Six local mappings and provenance

All six rows match the loaded policy on plan ID, INR and amount; all are locally `VALID` by mapping checks and `LINKED_UNVERIFIED` in the price workflow. Amounts below are paise.

| Plan | Interval | Amount minor | Local Plan ID | Mapping / approval provenance |
|---|---:|---:|---|---|
| BASIC | MONTH | 1,180,000 | `plan_Tvc4oiPXLmRGAv` | Synthetic approval/link audit |
| BASIC | YEAR | 14,160,000 | `plan_Tvc75n4yVR7qjF` | Synthetic approval/link audit |
| BUSINESS | MONTH | 2,360,000 | `plan_Tvc97TN170jln4` | Synthetic approval/link audit |
| BUSINESS | YEAR | 28,320,000 | `plan_TvcBEI2cTJOFAs` | Synthetic approval/link audit |
| ENTERPRISE | MONTH | 3,540,000 | `plan_TvcE02k1frJswL` | Synthetic approval/link audit |
| ENTERPRISE | YEAR | 42,480,000 | `plan_TvcGQZNV9Ss9Nc` | Synthetic approval/link audit |

Audit queries found distinct synthetic submitter and approver identities for each mapping, and each approval reason explicitly says “Synthetic Phase 5 workflow verification only; not an actual approval action.” The provider-link entries reference the owner authorization document, but do not constitute provider verification. Therefore none of these six DB approval rows is counted as an operational human approval. The status endpoint's 6/6 `VALID` mapping result checks policy/amount/currency/Plan ID consistency; it does not attest that price-approval audit provenance is operational. No plan-price or billing-mapping rows were changed in this check.

### Provider and webhook result

- **Provider verification: 0/6 in the actual-provider audit for this runtime.** The status endpoint reports `credentialsIndependentlyVerified=false`; no provider verification audit exists for the current scope. The owner previously reported successful six-plan GET checks, which were not repeated here. No plan/account mismatch was assessed in this run because the active credentials are synthetic and outbound provider traffic is blocked.
- The Platform Admin read-only Test Mode status returned HTTP 200: local mappings 6/6 valid, checkout disabled, provider verification false, webhook ingress disabled, HTTPS evidence false. `credentialsConfigured=true` in this response only means the synthetic runtime has structurally shaped fixture values.
- The code mounts `/api/v1/billing/webhooks/razorpay` only when its Test Mode approval and secret gates pass. The receiver uses raw request bytes, HMAC signature validation, merchant-account binding, and a durable inbox. Existing synthetic signature/inbox test results remain historical evidence; no tests were rerun here and no real provider event was received.
- No `devtunnel`, `cloudflared` or `ngrok` process was found. The previously supplied tunnel hostname refers to port 5000, while the current API is on 51000. The public endpoint is therefore **not verified to route to this runtime**. No public ingress was enabled.

### Current checkout preflight

At the initial Phase 7 check, the authenticated, read-only `/api/v1/platform/billing/test-mode` response reported **17 blockers**, including then-missing monthly and yearly cycle counts. This is a historical snapshot; the follow-up below records the current preflight result.

**Verdict:** local runtime and database identity **VERIFIED**; local mapping consistency **6/6 VALID** but approval rows are synthetic; actual provider verification **0/6 for this runtime**; webhook HTTPS routing and real delivery **NOT VERIFIED**; checkout **NO-GO**; production **NO-GO**.

Before the first BASIC Monthly Test Mode checkout: record the owner's finite cycle-count/expiry decision; perform real maker-checker price approval actions in the authorized isolated environment (or replace these explicitly synthetic rows through supported workflows); configure real Test Mode credentials and matching merchant Account ID; run the Platform Admin six-plan provider verification and persist its evidence; obtain Finance approval for GST/invoice/refund/credit-note decisions; configure and verify the current HTTPS webhook route and signing secret; record approved Test Mode activation and operational-evidence references; and pass the existing preflight without enabling Live Mode.

## Phase 7 — Genuine Test Mode integration readiness — 2026-11-08

### Configuration and secret boundary

- `backend/.env.razorpay-test.example` exists and is safe by default: provider mode is `disabled`; Test Checkout, webhook ingress, entitlement bridge and Live authorization are false; credential and approval-reference fields are empty. It is a template, not an active runtime configuration.
- `backend/.env.development` contains Test-prefixed credential fields and a syntactically valid Account ID field, but its `BILLING_PROVIDER_MODE` is `disabled`; Test approval, checkout, webhook and entitlement flags are false; external-verification approval/reference and scoped control are absent. Its database target is `localhost:5432/bidmi_dev`, not the disposable Phase 5 database. It was read only for presence/status metadata and was never used for a database connection or copied into the isolated runtime.
- The running Phase 5 API continues to use the generated synthetic provider and outbound network guard. No actual credentials were loaded into it. Merchant Account ID match is **UNVERIFIED**. Do not source the whole development env into an integration process.
- No secret value was printed in this work. The webhook secret in the development env was not used; this work does not establish whether it was exposed elsewhere. If an operator knows it was exposed, rotate it before configuring a webhook.
- There is no separate real-provider launch mode wired into `scripts/start-local.ps1`; it supports provider-disabled or synthetic/network-blocked startup. Do not remove the network guard or change the synthetic mode to reach Razorpay.

### Approval provenance and operator procedure

- **Genuine operational maker-checker approvals: 0/6.** The six local rows are immutable approved/linked records whose approval reasons explicitly label them synthetic. The submitter and approver are different synthetic users, which verifies the separation-of-duties rule in the test workflow but does not establish real operator approval. No automatic promotion or direct database correction was made.
- Use a fresh guarded disposable integration database for clean records; do not reuse `bidmi_dev` or treat the synthetic rows as approvals. An authorized Platform Admin A must create and submit each approved-price draft from Platform Billing. A different authorized Platform Admin B must review each submission against the owner-approved commercial document, approve with the authentic approval reference and actual decision reason, then link the corresponding existing Test Mode Plan ID using the owner authorization reference. The linking step remains `LINKED_UNVERIFIED`; it is not provider evidence. Preserve the current synthetic database and its audit history.
- The existing workflow will not re-review already approved/linked rows. It also prevents a second mapping of the same provider Plan ID while the synthetic row retains it. Do not attempt to “repair” these rows with SQL; a clean disposable integration database and genuine authorized Platform Admin accounts are required.

### Provider and webhook

- **Actual merchant verification: UNVERIFIED. Genuine provider plan verifications persisted: 0/6.** No Razorpay API calls were made. The presence of Test-prefixed fields in a disabled development env does not prove credential validity or Dashboard Account ID ownership. The prior owner-reported six-plan GET result was not replayed or represented as evidence in this integration scope.
- The application verification endpoint can fetch all six plan objects and persist an audit fingerprint after the six approved local mappings and genuine external-verification authorization are present. The controlled Node network guard supports an explicit host allowlist, but the current synthetic launcher does not enable provider access. No alternate provider-call path was used.
- Webhook HTTPS readiness is **BLOCKED**: there is no active tunnel client, no current endpoint routing evidence for API port `51000`, the isolated runtime has no webhook signing secret, and webhook ingress is off. Synthetic raw-body HMAC/inbox test results remain synthetic evidence. No real Razorpay-signed event was received. The receiver route remains `/api/v1/billing/webhooks/razorpay`.

### Preflight and blockers

At the initial Phase 7 check, there were **0/6** genuine operational price approvals and **0/6** provider verifications for this runtime. The six mapping rows were structurally consistent only. The later owner cycle-count decision and current preflight are recorded below.

| Owner | Remaining decision/evidence |
|---|---|
| BID MI owner | Approve monthly `total_count=12`, yearly `total_count=1`, new Buyer authorization after term expiry, and no automatic extension; supply a separate Test Mode checkout activation reference when appropriate. Existing owner authorization covers read-only verification but is not these decisions. |
| Finance | Decide GST applicability and inclusive/exclusive treatment, rate/jurisdiction/place of supply, supplier legal identity/GSTIN/address, invoice issuer/numbering/retention, customer billing requirements, refunds/tax reversals and credit notes. These remain unapproved. |
| Platform Admin operators | Use two genuine authorized admin identities to create, submit and approve the six prices in a clean disposable DB; link the six existing Plan IDs; provide the authentic maker-checker audit trail. |
| Infrastructure/operator | Supply real Test Mode credentials from approved secret storage, confirm the merchant Account ID against Dashboard evidence, create a separate integration runtime with only `api.razorpay.com` provider egress, configure the isolated HTTPS webhook and secret, and record approved backup/migration/recovery/monitoring evidence. |

**Initial Phase 7 verdict:** genuine maker-checker approval **0/6**; actual provider verification **0/6**; merchant Account ID **UNVERIFIED**; webhook HTTPS **NOT READY**; initial checkout preflight **17 blockers**; first BASIC Monthly Test Mode checkout **NOT READY**. The later follow-up below is the current cycle-policy/preflight record.

## Phase 7 follow-up — owner cycle policy loaded — 2026-11-08

- Created the requested owner approval record at [`BIDMI_SUBSCRIPTION_CYCLE_OWNER_APPROVAL_2026-11-08.md`](BIDMI_SUBSCRIPTION_CYCLE_OWNER_APPROVAL_2026-11-08.md), with the supplied conversation source/reference and limited scope. Finance, price maker-checker, provider verification, checkout activation, Live Mode and production approvals remain excluded.
- Updated only `subscriptionTerm` in [`BIDMI_RAZORPAY_TEST_MODE_POLICY.json`](BIDMI_RAZORPAY_TEST_MODE_POLICY.json): MONTH `12`, YEAR `1`, decision reference points to the canonical owner approval record. The policy file was renamed from the misleading `DRAFT_UNAPPROVED` name; its Finance and checkout fields remain pending/disabled. Prices, Plan IDs and billing intervals were not changed.
- Updated `scripts/start-local.ps1` to validate and report the approved cycle counts/reference rather than expecting null counts. The isolated runtime was restarted only after verifying the recorded database identity and exact owned process IDs. Startup reported 102 migrations up to date, the expected disposable database/role/marker, and the API connection matching that database. It loaded the updated policy; checkout, webhook ingress, entitlement bridge and Live Mode remain disabled; synthetic provider egress remains blocked.
- The authenticated live API preflight returned **14 blockers** (exit/status HTTP 200, `enableAllowed=false`), down from 17. It reports 0 missing cycle-count blockers, 6/6 locally valid mappings, Test Mode checkout disabled, and Finance policy pending. This does not change the synthetic provenance of local admin mapping rows or establish provider verification.
- Focused verification: commercial-policy, checkout-service and subscription-state tests **28/28 passed** (exit 0). Startup's runtime schema/policy validation passed. No Razorpay request, payment, provider subscription, production change or checkout activation occurred.

### Remaining preflight blockers and responsible owners

| Owner | Remaining evidence/decision |
|---|---|
| Platform Admin / commercial approver | Record genuine maker-checker price approval for all six plans using separate authorized submitter/reviewer identities and authentic references; policy checkout approval; Test Mode commercial approval reference; separate manual activation approval reference. Synthetic DB approval records do not count. |
| Finance / Tax | Approve tax treatment, GST collection, authoritative invoice policy and applicable invoice fields. Refund, tax reversal and credit-note policy also remain pending. |
| Infrastructure / operator | Configure actual Test Mode webhook signing secret and enable approved ingress; record HTTPS ownership/routing evidence and approval; provide approved backup, migration, deployment, monitoring and recovery evidence; load real Test Mode credentials securely and obtain independent provider-verification authorization/evidence for all six mappings. |
| Platform Admin / operator | Keep checkout disabled until the above evidence is present and the isolated preflight allows activation. The entitlement bridge remains disabled pending applicable approval/control. |

**Current checkout verdict:** NOT READY. Live Mode remains disabled.

## Phase 8 — operational Test Mode activation preparation — 2026-11-09

### Canonical approvals and policy

- The canonical cycle-count approval is [`BIDMI_SUBSCRIPTION_CYCLE_OWNER_APPROVAL_2026-11-08.md`](BIDMI_SUBSCRIPTION_CYCLE_OWNER_APPROVAL_2026-11-08.md), reference `BIDMI-OWNER-SUBSCRIPTION-CYCLES-2026-11-08`. It records MONTH `total_count=12`, YEAR `total_count=1`, fresh Buyer authorization after expiry and no automatic extension.
- The Test Mode policy is now [`BIDMI_RAZORPAY_TEST_MODE_POLICY.json`](BIDMI_RAZORPAY_TEST_MODE_POLICY.json); the misleading `RAZORPAY_TEST_MODE_POLICY_DRAFT_UNAPPROVED.json` path is retired. `scripts/start-local.ps1` reads the canonical filename and validates the cycle decision reference/counts.
- The policy parses against `CommercialPolicySchema`: 6 proposed price entries; monthly count 12; yearly count 1; checkout disabled; tax and invoice approvals false; Enterprise self-service false. This validates configuration shape and owner cycle terms only. It does not create genuine Platform Admin maker-checker approval records or provider evidence.
- The existing Finance decision form [`BIDMI_FINANCE_SUBSCRIPTION_TAX_INVOICE_APPROVAL.md`](BIDMI_FINANCE_SUBSCRIPTION_TAX_INVOICE_APPROVAL.md) remains the source for Finance review. GST, issuer, invoice, refund and credit-note decisions remain PENDING.

### Admin approvals, provider verification and webhook

- Genuine Platform Admin maker-checker approvals: **0/6** confirmed in this phase. The existing workflow supports independent submitter/reviewer, approve/reject, audit references and Test Mode Plan linking. Operators must use two distinct, genuinely authorized Platform Admin accounts in a fresh isolated database, submit each of six policy-matching prices, approve using the authentic commercial reference and actual decision reason, then link the corresponding existing Plan IDs with the real Test Mode authorization reference. Do not promote the existing synthetic rows or edit approval records directly.
- Genuine provider verifications: **0/6** in this phase; no Razorpay API calls were made. The isolated running process is in synthetic/network-blocked mode. `.env.development` is unsuitable as an integration configuration (provider disabled and its DB target is `bidmi_dev`); no credential values were copied or printed.
- HTTPS webhook readiness: **BLOCKED**. No `cloudflared`, `ngrok` or `devtunnel` command or process was found. The isolated API route is `/api/v1/billing/webhooks/razorpay`, but current public routing, signing-secret match and provider delivery are unverified. Webhook ingress remains disabled. Existing synthetic HMAC/inbox tests are not provider delivery evidence.

### Runtime and preflight evidence

- Read-only identity check matched the API process to disposable database `bidmi_phase5_ui_fa28b019`, role `bidmi_phase14`, loopback PostgreSQL port `55435`, API port `51000`; synthetic provider/network block and Live Mode disabled. No billing/database writes were performed.
- Last authenticated live preflight evidence remains **14 blockers**, `enableAllowed=false`, checkout disabled. A refresh attempt on 2026-11-09 did not complete because the synthetic Admin login did not produce the expected MFA challenge; no gate changes resulted. Therefore 14 is the last confirmed count, not a newly refreshed result.
- Tunnel software, current signed provider delivery, genuine maker-checker approvals, real credentials/account binding, migration/backup/deployment/monitoring/recovery operator evidence, and Finance approvals are not established by this phase. Local/disposable evidence must not be represented as production evidence.

### Focused verification and next actions

| Check | Result |
|---|---|
| Commercial policy schema parse | PASS — six entries; counts 12/1; checkout/tax/invoice remain disabled/unapproved; Enterprise self-service false (exit 0). |
| Policy + Core checkout focused tests | PASS — 21/21 (exit 0), including finite-count enforcement, fresh Buyer authorization, pending-tax fail-closed behavior, and Enterprise checkout denial. |
| First combined policy/pricing/checkout command | PARTIAL — policy and checkout cases passed; two DB-backed Platform pricing test files failed to initialize because `DATABASE_URL` was absent (23 passed, 2 failed, exit 1). These two DB tests were not counted as application assertion failures. |
| DB-backed maker-checker verification | BLOCKED — requires the guarded disposable DB connection in the test process. No fallback database was used. |
| Razorpay read-only verification / webhook delivery | NOT RUN — no real credentials were loaded, no active tunnel, and genuine mapping approvals are absent. |

Next human/operator actions: (1) run the six-price maker-checker workflow in the guarded disposable integration database using two real authorized Platform Admin identities; (2) provide/load actual Test Mode credentials through secure process secret storage and verify the merchant Account ID against Dashboard evidence; (3) provide the authentic Test Mode verification/activation references; (4) install and configure an approved HTTPS tunnel to API port `51000`, configure the Test Mode signing secret and approved event list, and retain actual delivery/worker evidence; (5) record distinct operator evidence for backup/recovery, migrations, deployment/rollback, monitoring/alerting and entitlement bridge; (6) obtain Finance decisions using the linked Finance form; (7) fix the synthetic Admin MFA test-login issue and rerun authenticated preflight. Keep checkout and Live Mode disabled until preflight genuinely passes.

**Phase 8 verdict:** cycle decision is canonical and schema-valid; synthetic local policy is loaded by the documented launcher; genuine maker-checker approvals **0/6**; provider verification **0/6**; HTTPS webhook **NOT READY**; last confirmed checkout preflight **14 blockers**; first manual BASIC Monthly Test Mode checkout **NOT READY**.

## Phase 9A — Platform Admin access and authenticated preflight — 2026-11-09

### Root cause and safe runtime recovery

- The prior local service record pointed to `bidmi_phase5_ui_fa28b019` while the shared synthetic account fixture was bound to `bidmi_phase14_local`. This fixture/runtime database mismatch made Admin login results unreliable; it was a local test-fixture/runtime pairing defect, not a demonstrated MFA implementation defect. The stale `bidmi_phase14_local` database had five pending migrations, so the guarded launcher correctly refused to migrate it.
- A new uniquely named disposable database, `bidmi_phase5_ui_81d2c9a4`, was created only after the launcher verified its marked loopback PostgreSQL cluster. The launcher applied all **102/102** migrations. Synthetic accounts were seeded using a database/role/port/system-ID/instance-guarded seeder into a separate fixture manifest for this database.
- Windows PowerShell 5.1 exposed three local launcher incompatibilities: PowerShell stripped quotes from inline Node code, `Start-Process -Environment` was unavailable, and `Invoke-RestMethod -NoProxy` was unsupported. The launcher now executes policy validation from a short-lived module file, applies/restores the child environment around process creation on PowerShell versions without `-Environment`, and probes only loopback HTTP with proxy use disabled. The guarded startup then succeeded; no unrelated process was stopped.
- Actual runtime at final verification: API `127.0.0.1:51001`, Buyer/Admin frontend `127.0.0.1:5175`, PostgreSQL `127.0.0.1:55435`, database `bidmi_phase5_ui_81d2c9a4`, role `bidmi_phase14`, marker `phase14-9234dbdffcb944f991396151bb5df8ca`. The launcher confirmed a live API PostgreSQL session matching this identity at startup. A later idle snapshot found no retained idle API connection (the API’s pool had released it); the API/frontend owner processes remained active and the migration ledger read **102/102 finished**. Checkout remained disabled.

### MFA and maker-checker browser evidence

- MFA: **2/2 PASS**, exit 0. The real Platform Admin UI challenge completed MFA setup/login; a dynamically generated code outside the accepted TOTP window was rejected with HTTP 401 and no access token, then valid MFA produced a Platform Admin session; `/auth/me` returned HTTP 200 with `PLATFORM_SUPER_ADMIN`. MFA and rate limits were not weakened.
- The test helper now waits for the actual login/MFA HTTP responses, reports an explicit login rejection instead of waiting only on URL navigation, waits for a safer TOTP freshness window, and retries once only after a provider response explicitly identifies an invalid/expired code. This mirrors the established guarded storage-state helper. No fixed OTP is used.
- Two-Admin pricing UI: submitter scenario **1/1 PASS**, exit 0; reviewer scenario **1/1 PASS**, exit 0. One synthetic Admin created/submitted an unapproved disposable draft; a different synthetic Admin opened its review dialog. No review decision, approval, provider link or genuine approval record was created. This demonstrates synthetic UI access only; it does not verify genuine operator identities or count as a commercial approval.
- Early focused attempts correctly exposed the Platform Admin login limiter (`strictRateLimit`: 3 attempts/IP/15 minutes); additional requests received HTTP 429. The rate limit was left intact, and tests resumed after its window. Two subsequent failures were inaccurate test locators (`Draft commercial proposals only` did not match the actual alert copy; the actual modal title is `Review Business month`). The assertions were corrected to match rendered UI and the focused scenarios passed.

### Pricing tests and current authenticated preflight

- Previously blocked pricing tests: **10/10 PASS**, exit 0, when supplied the exact verified disposable `DATABASE_URL`: `plan-pricing.repository.test.mts` and `plan-pricing.service.test.mts`. These are unit tests with a fake SQL pool; the environment URL satisfies Prisma module initialization but these tests do not themselves open a PostgreSQL connection. Database-backed verification comes from the guarded migration replay, authenticated application requests, and live API session check above.
- Authenticated preflight was refreshed after the synthetic draft workflow: **23 blockers**, checkout `enabled=false`, `enableAllowed=false`; browser check **1/1 PASS**, exit 0. The endpoint returns these blocker descriptions (not separate machine IDs):
  1. `BILLING_CONTROL_ENVIRONMENT must be set to a deployment-specific value`
  2. `Razorpay Test Mode must be selected; Live Mode is not supported by this control`
  3. `BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED is not true`
  4. `Test Mode Key ID and secret are missing or structurally invalid`
  5. `Razorpay webhook secret is not configured`
  6. `Approved Razorpay webhook ingress is not enabled`
  7. `Webhook HTTPS ownership and routing evidence is missing`
  8. `Approved Test Mode commercial reference is missing`
  9. `Separate manual Test Mode activation approval reference is missing`
  10. `Commercial policy checkout approval is missing`
  11. `tax approval is pending`
  12. `invoice approval is pending`
  13. `checkout is disabled`
  14. `Approved subscription GST collection and authoritative tax invoice policies are missing`
  15. `BILLING_ENTITLEMENT_BRIDGE_ENABLED is not true`
  16. `Environment backup, migration, deployment, monitoring and recovery gates lack approved evidence`
  17. `BASIC_MONTH approved database price and policy mapping is missing`
  18. `BASIC_YEAR approved database price and policy mapping is missing`
  19. `BUSINESS_MONTH approved database price and policy mapping is missing`
  20. `BUSINESS_YEAR approved database price and policy mapping is missing`
  21. `ENTERPRISE_MONTH approved database price and policy mapping is missing`
  22. `ENTERPRISE_YEAR approved database price and policy mapping is missing`
  23. `Independent Razorpay credential and Plan ID verification requires separate external Test Mode authorization`

### Phase 9A result

- Local Platform Admin authentication and isolated pricing UI are **TECHNICALLY READY FOR AUTHORIZED OPERATOR ACTIONS**. The two tested accounts were synthetic; use real independently authorized Admin accounts for commercial maker-checker approvals. Synthetic fixture prices are not approval evidence.
- Current genuine Platform Admin commercial approvals: **0/6**. Genuine Razorpay provider verifications: **0/6**. Finance tax/invoice/refund/credit-note approvals remain pending. Checkout and Live Mode remain disabled. No provider API calls, subscriptions or payments were made.
- Focused checks: policy/checkout tests **21/21 PASS** (exit 0); pricing unit tests **10/10 PASS** (exit 0); MFA browser **2/2 PASS** (exit 0); authenticated preflight browser **1/1 PASS** (exit 0); submitter UI **1/1 PASS** (exit 0); reviewer UI **1/1 PASS** (exit 0); Playwright spec syntax `node --check` **PASS** (exit 0). No full regression suite was rerun.
- Remaining blockers are business/operational: authentic six-price maker-checker actions by separate authorized Admins, Test Mode-specific commercial and activation references, secure real Test Mode credentials/account binding, independent provider verification, approved HTTPS/webhook signing and delivery evidence, Finance decisions, entitlement bridge approval, and the required environment backup/migration/deployment/monitoring/recovery evidence. The **23-blocker preflight** remains authoritative; first BASIC Monthly manual checkout is **NOT READY**.

## Scope

This phase corrects the architecture and closes the new Procurement provider-operation reservation path. It does not change the database schema, Core payment behavior, plan values, legacy entitlement checks, or organization access.

## Validation status

The earlier Phase 4B test report records the baseline available at that time: 159 passed, 8 database-backed tests skipped, 1 unauthenticated Platform billing route test passed, and 2 authenticated billing E2E tests skipped for missing synthetic account state. That is historical evidence, not a fresh Phase 5 result.

Fresh Phase 5 checks were run against the current working tree. Database-backed tests require a dedicated disposable migrated PostgreSQL database; authenticated browser tests require synthetic Buyer and Platform Admin storage states and an isolated backend. No development/staging/production database or real account was substituted.

## Migration and data boundary

- No Prisma schema change or migration was created/applied by this correction.
- The destructive Procurement migration remains unchanged; populated test rehearsal evidence is in `PHASE3A_MIGRATION_REVIEW.md`.
- Environment migration ledgers remain unknown; no authorized target/database credentials were supplied.
- No provider calls, live charging, production data access, plan updates, or legacy entitlement changes were performed.

## Fresh checks

| Check | Result |
|---|---|
| Backend TypeScript | PASS — `backend/node_modules/.bin/tsc.cmd --noEmit`. |
| Backend unit/regression suite | PASS — 168 tests discovered, 160 passed, 0 failed, 8 database-backed tests skipped. The sandbox required a temporary `os.userInfo()` preload and a non-connectable loopback `DATABASE_URL`; both were removed from the process after the run. |
| Prisma schema validation | PASS — `backend/node_modules/.bin/prisma.cmd validate`; schema is valid. Prisma loads local `.env` configuration but validation did not connect to a database. |
| Frontend ESLint | PASS — configured lint targets completed without errors. |
| Frontend production build | PASS — Vite production build completed. |
| Backend bundle | PASS — `npm.cmd run build` generated the backend and seed bundles. |
| Billing database integration tests | NOT RUN — no dedicated disposable migrated PostgreSQL database or `BILLING_TEST_DATABASE_URL` was available. Eight existing DB-backed tests therefore skipped. No DB was contacted. |
| Authenticated Buyer/Platform E2E | BLOCKED — Playwright discovered both existing tests and skipped both because `PLAYWRIGHT_BILLING_BUYER_STATE` and `PLAYWRIGHT_BILLING_PLATFORM_STATE` synthetic authenticated storage states were not supplied. No authenticated backend fixtures were available. |
| Git whitespace check | Not used as a phase gate because the working tree contains extensive pre-existing changes; avoid making unrelated cleanup edits. |

The eight skipped database cases are: Phase 1 billing migration constraints/tenant lifecycle; provider-operation concurrency and ambiguity recovery; durable inbox deduplication/leases/retries/quarantine; synchronizer payment deduplication/approval-gated activation; reconciliation of known/ambiguous provider state; Core lifecycle preservation of legacy Procurement records; Core checkout persistence/idempotency; and customer billing/checkout verification organization scoping.

## Scope and conclusions

- No production or shared database was read or changed. No migration was applied and no migration file was rewritten.
- No live/test Razorpay request, charge, plan price change, organization plan assignment, or entitlement change was made.
- No Procurement checkout, separate add-on billing lifecycle, or add-on billing portal is implemented by this correction. Existing Procurement access and legacy subscription checks remain untouched.
- New reservations through the shared provider-operation store now accept only `BIDMI_CORE`. Historical `IRAVYA_PROCUREMENT` operation rows remain readable by reconciliation; the existing database integration fixture now seeds a historical row directly to verify preservation behavior instead of creating a new add-on operation through the store.
- The requested DB integration and authenticated browser scenarios remain unverified; Phase 5 release readiness is therefore NO-GO for entitlement cutover or shared-environment deployment.

## Phase 9B — Remaining Razorpay Test Mode preparation (2026-11-09)

### Stage results

| Stage | Status | Evidence from this run | Missing prerequisite / next owner | Current preflight blockers |
|---|---|---|---|---|
| A — Integration environment | COMPLETED for isolated local preparation; Razorpay runtime BLOCKED | Current disposable identity: `bidmi_phase5_ui_81d2c9a4`, role `bidmi_phase14`, loopback PostgreSQL `127.0.0.1:55435`, marker `phase14-9234dbdffcb944f991396151bb5df8ca`; migration ledger `102/102`. API `127.0.0.1:51001/health` and frontend `127.0.0.1:5175/auth/platform` returned HTTP 200. Runtime metadata reports policy loaded, MONTH=12/YEAR=1 loaded, checkout disabled, Finance tax/invoice approvals false. Provider mode remains disabled; this is not a real Razorpay integration runtime. | Operator: provision a separate clean, guarded Test Mode runtime for genuine approval records and securely load only verified Test Mode configuration. Do not promote synthetic records in this database. | 23 overall |
| B — Genuine pricing approvals | REQUIRES HUMAN ACTION | Synthetic maker/checker UI evidence remains 1 submitter test + 1 different reviewer test; no decision was made. Genuine Platform Admin approvals remain **0/6**. The current database contains synthetic test state and must not be reused as evidence of real approval. | Two authorized, distinct Platform Admins: Admin A creates/submits the six owner-approved price proposals with actual references; Admin B reviews and approves each proposal; then an authorized Admin links the existing provider IDs with the traceable Test Mode verification reference. Preserve each UI audit record. | 23 overall |
| C — Credentials and merchant | BLOCKED | The recorded owner authorization covers isolated read-only Test Mode verification, but genuine Test Mode credentials and a merchant identity match are unavailable in the isolated runtime. No credential values were read into output. | Operator: securely configure `BILLING_PROVIDER_MODE=razorpay_test`, `RAZORPAY_KEY_ID` (`rzp_test_`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_ACCOUNT_ID`, `BILLING_CONTROL_ENVIRONMENT`, `BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED=true`, and `BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF` in the separate isolated runtime; verify Account ID against the intended Test Mode Dashboard. Keep Live credentials absent. | 23 overall |
| D — Six-plan verification | BLOCKED, **0/6 genuine** | No provider request or audited verification action was run. No subscription or payment was created. | Depends on B and C. After real approvals and credentials, use the existing Platform Admin read-only verification action and persist the actual result for each mapping. | 23 overall |
| E — HTTPS webhook | BLOCKED | `cloudflared`, `ngrok`, and `devtunnel` were not found on PATH. Process enumeration was denied by the host boundary. Therefore the public route, Dashboard settings, webhook-secret match, and actual provider delivery are unverified. Existing synthetic HMAC/inbox tests are not provider evidence. | Infrastructure operator: select an approved HTTPS tunnel, route only to API port 51001 at `/api/v1/billing/webhooks/razorpay`, load the Test Mode signing secret via secure storage, configure the Dashboard events, and verify one real signed provider delivery plus inbox/worker processing. Do not expose other ports. | 23 overall |
| F — Finance | REQUIRES FINANCE DECISIONS | The existing [Finance approval form](BIDMI_FINANCE_SUBSCRIPTION_TAX_INVOICE_APPROVAL.md) remains PENDING. It identifies the schema fields and implementation constraints. No Finance approval was added. | Finance: decide GST applicability/rate/source/jurisdiction and inclusive/exclusive treatment; supplier identity/GSTIN/address; authoritative issuer; invoice numbering and retention reference; required customer billing data; refund/tax reversal and credit-note policy. Current invoice implementation supports only inclusive 18% and APPLICATION as issuer; if Finance chooses differently, code changes are required before checkout. | 23 overall |
| G — Operations | PARTIAL; local synthetic evidence passed | `npm run test:backup-recovery` exit 0: **8/8**; unique temporary cluster stopped and removed. `npm run test:backup-integrity` exit 0: **4/4**. Fresh isolated test replayed **102 migrations** and entitlement tests passed **2/2** (exit 0). `npm run test:migrations:safety-audit` exit 0: **3/3** after correcting stale audit assertions. `npm run test:release-gate` exit 0: **6/6 policy tests**. These are local/disposable evidence only; the release-gate suite validates evidence shape, not a deployed environment. | Operator/infrastructure owner: provide actual, traceable approval references and artifacts for the target environment’s backup/recovery, migration ledger/pending/drift review, deployment/rollback, worker startup, monitoring and alerting. No production/staging operational evidence is inferred. The migration chain has no down migrations; recovery must use a verified backup or reviewed forward fix, not an assumed reverse migration. | 23 overall |
| H — Guarded preflight | BLOCKED | Fresh authenticated Playwright check used the database-specific synthetic Admin fixture: **1/1 PASS**, exit 0. Preflight reports **23 blockers**, `enableAllowed=false`, `enabled=false`; checkout remains disabled. The first attempt used the generic stale fixture and received HTTP 401; it was not retried until the exact DB-bound fixture was selected. | Resolve only genuine prerequisites in B–G, then rerun the same authenticated preflight. No gate was bypassed. | 23 overall |

The release evidence contract requires real references and matching facts: `backup.approvalRef`, `artifactAvailable`, `integrityVerified`, `isolatedRestoreVerified`; `migration.approvalRef`, `targetIdentityVerified`, `ledgerComplete`, `driftReviewed`, `pendingReviewed`; and `deployment.approvalRef` plus `hostAuthorized`, `dockerComposeValidated`, `nginxValidated`, `tlsValid`, `firewallReviewed`, `healthChecksVerified`, `workerStartupVerified`, `monitoringVerified`, `rollbackVerified`. The isolated synthetic rehearsals above do not populate or approve these target-environment records.

### Targeted fixes and verification

- Updated `backend/test/migration-safety.test.mjs`: the chain is 102 directories, not 101; `20261019130000_bidmi_owned_procurement` is intentionally comment-only and retains legacy tables/data, so it no longer belongs in the destructive-operation allowlist. Focused audit now passes 3/3. No migration SQL was changed.
- Fixed the synthetic entitlement integration fixture to set `providerCreatedAt` on its successful payment. The runtime correctly denied entitlement without provider payment timestamp evidence. After the fixture correction, fresh-disposable entitlement integration passed 2/2; no entitlement logic was weakened.
- Corrected the preflight browser invocation to use the exact database-specific synthetic Admin fixture. Final guarded check passed 1/1 and returned the same 23 blockers.
- Preflight command: `frontend/node_modules/.bin/playwright.cmd test --config=playwright.config.js e2e/phase14-authenticated-local.spec.js --grep "Platform Admin reads current Test Mode preflight while checkout stays disabled"` with the isolated API/frontend URLs and `PHASE14_FIXTURE_FILE=../.phase14-local/phase14-test-accounts-81d2c9a4.json`; exit 0, 1/1.

### Current authenticated preflight blockers

1. `BILLING_CONTROL_ENVIRONMENT` deployment-specific value missing.
2. Razorpay Test Mode not selected.
3. `BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED` not true.
4. Test Mode Key ID/secret missing or structurally invalid.
5. Webhook signing secret missing.
6. Approved webhook ingress disabled.
7. HTTPS webhook ownership/routing evidence missing.
8. Test Mode commercial approval reference missing.
9. Separate manual Test Mode activation reference missing.
10. Commercial policy checkout approval missing.
11. Finance tax approval pending.
12. Finance invoice approval pending.
13. Checkout disabled.
14. Approved GST collection and authoritative tax-invoice policy missing.
15. Entitlement bridge disabled.
16. Approved environment backup, migration, deployment, monitoring and recovery evidence missing.
17–22. Approved database price/policy mappings missing for BASIC_MONTH, BASIC_YEAR, BUSINESS_MONTH, BUSINESS_YEAR, ENTERPRISE_MONTH and ENTERPRISE_YEAR.
23. Independent Razorpay credential and Plan ID verification authorization/evidence is missing from the runtime record. Owner authorization is already recorded; the isolated runtime still lacks the corresponding configured verification reference and genuine results.

**Phase 9B verdict:** isolated local preparation is operational; first manual BASIC Monthly Razorpay Test Mode checkout is **NOT READY**. Genuine Platform Admin approvals are 0/6, provider verification is 0/6 in the isolated audit record, Finance decisions remain pending, no current HTTPS tunnel was verified, and preflight still has 23 blockers. No provider calls, subscriptions, payments, Live Mode changes, production changes, or pushes were made.

## Phase 9C — Fresh isolated integration runtime (2026-11-09)

### Runtime identity and health

- A new database, `bidmi_phase5_ui_9fc8c8ad`, was created inside the existing marked loopback-only disposable PostgreSQL cluster. The previous disposable database was preserved. No development, shared, staging, or production database was used.
- Verified identity: database `bidmi_phase5_ui_9fc8c8ad`; role `bidmi_phase14`; host `127.0.0.1`; PostgreSQL port `55435`; system identifier `7701228541951836008`; marker `phase14-9234dbdffcb944f991396151bb5df8ca`.
- Fresh migration replay found/applied **102/102** migrations. Independent ledger query returned `102|102|0` (total, finished, unfinished).
- API `http://127.0.0.1:51001/api/v1/health` returned HTTP 200; frontend `http://127.0.0.1:5175/auth/platform` returned HTTP 200; read-only public catalog returned HTTP 200 with checkout unavailable.
- Independent `pg_stat_activity` verification after the public catalog request found one API session bound to the exact new database, loopback host, expected role, and the run-specific application name. The launcher’s own startup session check also matched this identity.

### Policy and clean approval state

- The guarded launcher loaded and validated all six owner-approved Test Mode policy entries and the recorded cycle decision. Runtime policy values: MONTH `total_count=12`, YEAR `total_count=1`; trial disabled; Enterprise self-service disabled; checkout disabled; Finance tax/invoice approvals pending; retention mode `SEPARATE_POLICY`.
- The owner policy file is configuration only. The fresh database has **6 price rows, 0 approved, 0 provider-linked**; these are migration-created drafts, not approvals. No Platform Admin users or synthetic approval fixtures were seeded. Live Mode remains unauthorized and provider mode is forced to `disabled` by the launcher.
- The server-side checkout path reads the approved interval cycle count and passes it as Razorpay `total_count`; expiry does not recreate a subscription. No provider operation was invoked.

### Admin and credential readiness

- `/auth/platform` is reachable. An unauthenticated request to `/api/v1/platform/billing/test-mode` returned HTTP 401. The fresh database contains **0 Platform Admin accounts**, so no real Admin login or maker-checker action can be performed yet. Prior synthetic UI coverage is not evidence for real operators.
- Do not run the generic Prisma seed or the synthetic-fixture seeder to create approvers. The supported Platform Admin “create operator” action requires an already authenticated Platform Super Admin; no approved first-admin bootstrap route was found in the inspected startup/auth path.
- First human action: the owner/security operator must provision the first real, authorized Platform Super Admin through an approved secure bootstrap procedure. That Admin must complete MFA and provision/enable a second distinct real Admin. Then Admin A submits six price proposals using actual references; Admin B independently approves each; an authorized Admin links the six existing Razorpay IDs through the audited UI. No approvals or links have been created here.
- The current guarded local launcher intentionally sets provider mode to `disabled`, leaves provider credentials empty, blocks external network access in its synthetic mode, and does not accept a secure Test Mode credential source. Never add keys to `.env.development`, `.env.example`, or the placeholder template. For a later, separately reviewed Test Mode launcher, load `RAZORPAY_KEY_ID` (`rzp_test_`), `RAZORPAY_KEY_SECRET`, `RAZORPAY_ACCOUNT_ID`, and `RAZORPAY_WEBHOOK_SECRET` only from an approved secret store directly into the API child process; configure `BILLING_PROVIDER_MODE=razorpay_test`, `BILLING_CONTROL_ENVIRONMENT`, and the actual external-verification authorization/reference separately. Do not place values in command lines, logs, reports, or tracked files.

### Focused checks and verdict

- Guarded runtime startup and 102-migration replay: **PASS**, exit 0.
- Independent API session/database identity and migration ledger: **PASS**.
- Commercial policy loader: **PASS** (6 entries; 12/1 cycles; checkout false; tax/invoice pending; Enterprise self-service false).
- API health, public catalog, and Platform login page: **PASS**, HTTP 200.
- Unauthenticated Platform billing preflight denial: **PASS**, HTTP 401.
- Genuine Admin identities, genuine Platform approvals, provider credentials/merchant match, and provider verification: **NOT VERIFIED**; no fake users or approvals created.

**Phase 9C verdict:** the new disposable database, API and frontend are ready for safe local human-operator preparation, but not genuine maker-checker approval or provider verification. Checkout, webhook ingress and Live Mode remain disabled. First BASIC Monthly Test Mode Checkout remains **NOT READY**. No provider calls, payments, production changes or pushes were made.
