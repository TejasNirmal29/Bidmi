# BID MI Server and Razorpay Six-Plan Audit

**Audit date:** 2026-11-03 (Asia/Calcutta)  
**Scope:** Read-only local source/configuration review; no server or provider operations.

## Executive verdicts

| Area | Verdict | Evidence |
|---|---|---|
| Application code | PARTIALLY IMPLEMENTED; six-plan external verification BLOCKED | Generic plan catalog, price slots and Core checkout can handle plan code plus MONTH/YEAR. Release preflight, Platform Admin provider verification and Test Mode UI still hardcode four BASIC/BUSINESS mappings. |
| Server deployment | NOT VERIFIED — SERVER ACCESS REQUIRED | No server hostname, authorized SSH/deployment identity, or server read-only interface was supplied. An installed local `ssh.exe` is only a client binary and does not establish access. No SSH, health request, log query or server command was attempted. |
| Deployed version vs local Phase 55/56 | UNKNOWN | No deployment access. Local HEAD is `5ac9a39da5aa045d1e3a7ec76167725da3843f55` on `main`, but the working tree is dirty (149 modified tracked paths plus untracked work), so HEAD alone does not identify the complete audited source snapshot. |
| Six-plan DB inventory | NOT VERIFIED | No explicitly authorized read-only database connection was supplied. No plan/subscription records were queried. |
| Razorpay Test Mode | BLOCKED | Local process preflight is missing all required Test Mode configuration and approval evidence. No provider/dashboard call was made. |
| Production | NO-GO | Server/deployment, DB inventory, approvals, provider verification, tax, webhook, backup/restore and deployment evidence are absent or unverified. |

## Six proposed prices and current record status

The proposed prices below came from the Phase 57 instruction; they are **not treated as Finance-approved**. GST treatment is pending. Paise are the integer minor units expected by the billing schema.

| Plan / tier | Interval | Proposed INR amount | Proposed paise | Database record, ID, approval, effective date, provider mapping, uniqueness, checkout |
|---|---|---:|---:|---|
| BASIC / SILVER | Monthly | ₹10,000 | 1,000,000 | NOT VERIFIED |
| BASIC / SILVER | Yearly | ₹1,20,000 | 12,000,000 | NOT VERIFIED |
| BUSINESS / GOLD | Monthly | ₹20,000 | 2,000,000 | NOT VERIFIED |
| BUSINESS / GOLD | Yearly | ₹2,40,000 | 24,000,000 | NOT VERIFIED |
| ENTERPRISE / DIAMOND | Monthly | ₹30,000 | 3,000,000 | NOT VERIFIED |
| ENTERPRISE / DIAMOND | Yearly | ₹3,60,000 | 36,000,000 | NOT VERIFIED |

The local `fixed-plan-pricing.mts` currently contains older unapproved draft proposals (Basic ₹1,999/₹19,990; Business ₹5,999/₹59,990; Enterprise “starting at” ₹14,999/₹149,990, GST excluded). These are marked draft/proposal in source and are not DB approvals or evidence of deployed/customer-facing prices. They differ from the new Phase 57 proposal and were not changed. Do not publish or approve either set without Finance decisions, including GST treatment.

## Feature inventory

| Feature | Classification | Audit finding |
|---|---|---|
| Razorpay provider client and Test/Live mode separation | IMPLEMENTED AND TESTED (synthetic) | Test mode requires `rzp_test_` ID and server secret; Live mode requires a separate explicit authorization gate. Live mode was disabled in local process state. |
| Subscription DB models and price history | IMPLEMENTED AND TESTED (disposable) | `PlanPrice`, `OrganizationSubscription`, `PaymentTransaction`, provider-operation, history and webhook models exist. Price amounts use integer minor units; provider Plan ID is unique; plan-price version is scoped by plan and interval. No live DB inventory was performed. |
| BASIC/BUSINESS/ENTERPRISE plan catalog | IMPLEMENTED, DB STATE NOT VERIFIED | Three plan codes exist in catalog logic; Enterprise sales-assisted/contact-sales behavior is implemented. Dynamic catalog tests cover an Enterprise price leading to checkout when otherwise approved. No existing server records verified. |
| Monthly and yearly pricing | IMPLEMENTED AND TESTED (synthetic/disposable) | `BillingInterval` supports `MONTH` and `YEAR`; draft APIs and repository tests are generic by plan code and interval. |
| Buyer checkout and subscription creation | IMPLEMENTED AND TESTED (synthetic) | Buyer `PROCUREMENT_ADMIN` is required; server resolves price, plan ID and tenant; an idempotency key is required; provider creation creates pending authorization only. No real checkout ran. |
| Checkout verification and entitlement activation | IMPLEMENTED AND TESTED (synthetic) | Server verifies signature, payment identity/amount and subscription ownership. Activation requires verified provider evidence and approved policy; no browser-only activation. |
| Webhook HMAC, replay protection and processing | IMPLEMENTED AND TESTED (synthetic) | Raw body is authenticated before durable inbox enqueue; duplicate/replay and retry behavior are covered. External routing/secret not configured here. |
| Renewal, payment failure and cancellation | PARTIALLY IMPLEMENTED | Lifecycle and webhook processing exist; exact retry/grace/tax/invoice/cancellation policy and real provider lifecycle remain approval/configuration dependent. |
| Upgrade/downgrade | PARTIALLY IMPLEMENTED | Plan-change requests/review exist; review approval is not evidence that a provider subscription was changed. Actual provider change/proration behavior requires policy and implementation verification. |
| Platform Admin billing management | IMPLEMENTED; six-map provider verification BLOCKED | Draft/approval, billing oversight, Test Mode controls and audit history exist. The Test Mode provider verification path requires four hardcoded mappings. |
| Buyer subscription management | PARTIALLY IMPLEMENTED | Buyer catalog/checkout/history-facing billing code exists; real provider checkout and complete lifecycle are blocked by configuration. |
| Enterprise subscription billing | PARTIALLY IMPLEMENTED | Generic catalog/checkout can handle a priced Enterprise code in synthetic tests, while current sales-assisted behavior is used if no approved Enterprise price is available. Six-plan verification/preflight do not include Enterprise, so no complete Enterprise Test Mode path is established. |

## Configuration and server status

Status-only `npm run release:preflight` returned `ready:false`, exit **1** (expected fail-closed). The local process-environment presence check printed only statuses, never secret values:

- `BILLING_PROVIDER_MODE`: unset (application default is disabled); Test approval, Test checkout, external verification, webhook ingress/routing approval and entitlement bridge: false/unset.
- Test-format Key ID: absent; Key Secret: absent; Webhook signing secret: absent.
- Commercial policy JSON: absent. Preflight reports each of the existing four plan checks and `fourPlanMappings` as `MISSING`.
- `liveModeDisabled`: VALID.

`backend/.env.razorpay-test.example` is a template with all gates disabled and values blank. This does not describe the deployment. No local `.env` was used to infer server state and no secret was displayed. No evidence was supplied for server OS, deployment directory, image/revision, systemd/Docker processes, Nginx/HTTPS, database connectivity/schema ledger, workers/outbox, health endpoints or logs: all are NOT VERIFIED.

## Exact four-plan limitations and six-plan compatibility

The commercial policy schema, draft-price DTO/repository, Core checkout DTO/service and database interval model are generic. The six requested amounts fit the current positive signed 32-bit integer `amountMinor` field (maximum proposed value is 36,000,000 paise).

The following pieces still require deliberate six-plan support before external verification:

1. `backend/src/modules/billing/domain/release-config-preflight.mts`: `requiredVariants` lists four variants and requires `policy.prices.length` equal four. A six-entry policy cannot pass this check as written; it must require the exact six mappings and reject missing, duplicate and unexpected variants/duplicate provider IDs.
2. `backend/src/modules/billing/platform/test-checkout-control.mts`: database/policy mapping validation and persisted verification evidence recognize only the same four variants. Extend fingerprint and audit evidence to all six and invalidate stale four-plan verification.
3. `backend/src/modules/billing/platform/platform-billing.controller.mts`: external verifier performs four Plan fetches and records four verified variants. Change only after authorized requirements are approved; assert amount, currency, period and interval for all six.
4. `frontend/src/views/Platform/Billing/TestModeControls.jsx`: explanatory text, empty state and mapping table describe four mappings. Update to six only alongside server validation.
5. Preflight/provider-control tests contain four-plan fixtures and assertions. Add six-plan coverage including missing Enterprise month/year, duplicate mapping/ID, amount/currency/interval mismatch, and no provider request when prerequisites fail.
6. Commercial amount/tax draft presentation: current `fixed-plan-pricing.mts` contains old proposals, including “starting at” Enterprise; decide whether that proposal mechanism should be replaced/retired only after Finance approves the six price points and GST treatment. Do not seed or publish proposed prices during this audit.

No schema migration appears necessary merely to represent six code/interval pairs: `PlanPrice` is generic and has no fixed four-row limit; its uniqueness rules allow versioned prices for each interval. Existing Plan rows, price versions, approvals, active subscriptions and policy records are nevertheless NOT VERIFIED in any database. The existing procurement entitlement mapping is BASIC→SILVER, BUSINESS→GOLD, ENTERPRISE→DIAMOND; this is a feature entitlement mapping, not proof of subscription price/provider mapping.

## Security and release gates

- No client-side secret exposure was found in the inspected flow: only the public Razorpay Key ID is returned for Checkout; Key Secret and webhook secret stay server-side.
- Checkout verifies on the server; a browser callback alone does not grant entitlement. Tenant ownership, signature, provider payment linkage, idempotency and pending-before-verified behavior have synthetic test coverage.
- Webhook endpoint in source is `/api/v1/billing/webhooks/razorpay`; production HTTPS routing and secret configuration are NOT VERIFIED.
- Provider verification is an external operation even though its Plan lookups are read-only. It is gated by explicit external verification authorization, approval reference, exact operator confirmation, Test Mode credentials and approved local mappings. None was confirmed, so it was not invoked.
- Existing release preflight also requires commercial, webhook, backup/restore, migration, deployment/monitoring and provider-plan evidence. Do not enable checkout, modify approval flags, apply migrations, or bypass the release gate as part of setup.

## Verification run

| Check | Result | Exit |
|---|---:|---:|
| Local `npm run release:preflight` | `ready:false`; Live Mode disabled; four mapping statuses missing | 1 (expected fail-closed) |
| Backend TypeScript check | Passed | 0 |
| Prisma schema validation | Passed | 0 (schema validation only; no database connection) |
| Focused release/fixed-plan policy unit tests | 8 passed, 0 failed, 0 skipped | 0 |
| Plan-pricing service test, fresh disposable PostgreSQL | 3 passed, 0 failed, 0 skipped; 98 migrations applied to disposable DB | 0 |
| Customer billing/catalog test, fresh disposable PostgreSQL | 10 passed, 0 failed, 0 skipped; 98 migrations applied to disposable DB | 0 |
| Initial direct DB-dependent test invocation | 8 tests passed; 2 test files could not initialize because DATABASE_URL is intentionally not set outside the disposable harness | 1 (setup-only); both files passed in isolated runs above |
| External Razorpay calls | Not run | N/A |
| Server health/deployment and read-only subscription inventory | Not run — no authorized target/access supplied | N/A |

No source/runtime code, database records or deployment configuration were modified.

## Required operator actions, in priority order

1. **Finance:** approve/reject each of the six proposed INR prices, currency, effective date and billing cadence; decide inclusive/exclusive GST, authoritative tax source/place-of-supply and invoice issuer/numbering/compliance rules. Proposed numbers above are not approval.
2. **Platform Admin + Finance:** confirm the actual BASIC/SILVER, BUSINESS/GOLD and ENTERPRISE/DIAMOND plan records and procurement entitlement/feature limits in the authorized target. Do not create duplicate plans or prices before inspecting that target.
3. **Infrastructure/security:** supply an authorized read-only server access method and a separate authorized read-only database identity/connection route. Record server/database identity first; then inventory six combinations and redact host/user/secret material from evidence.
4. **Platform Admin:** obtain six unique Razorpay Test Mode Plan IDs in the correct account and verify each against the Finance-approved amount, INR currency and monthly/yearly provider period. Never reuse synthetic IDs.
5. **Infrastructure/security:** populate isolated Test Mode key ID/secret and webhook signing secret through approved secret storage; configure and prove HTTPS webhook routing and delivery/replay handling.
6. **Release owner:** record separate external-test authorization, activation approval, operational/backup/migration/deployment evidence. Run six-plan status preflight and code tests after the hardcoded four-map changes are reviewed and implemented; only then use the explicit Platform Admin verification action.

## Required final response fields

- **SERVER:** NOT VERIFIED — SERVER ACCESS REQUIRED
- **DEPLOYED VERSION:** UNKNOWN
- **BASIC:** Monthly ₹10,000 / Yearly ₹1,20,000 — proposed only; DB record, approval, provider mapping and checkout NOT VERIFIED
- **BUSINESS:** Monthly ₹20,000 / Yearly ₹2,40,000 — proposed only; DB record, approval, provider mapping and checkout NOT VERIFIED
- **ENTERPRISE:** Monthly ₹30,000 / Yearly ₹3,60,000 — proposed only; DB record, approval, provider mapping and checkout NOT VERIFIED
- **RAZORPAY TEST MODE:** BLOCKED
- **PRODUCTION:** NO-GO
