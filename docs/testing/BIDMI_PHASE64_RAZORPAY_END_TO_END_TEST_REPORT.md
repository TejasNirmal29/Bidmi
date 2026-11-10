# BID MI Phase 64 — Razorpay End-to-End Test Report

**Date:** 2026-11-03  
**Scope:** Local disposable-environment verification and authorization preflight. No Razorpay API call, customer payment, staging login, deployment, shared/production database access, or Live Mode activity occurred.

## 1. Executive summary

The complete guarded backend suite passed **293/293** on a fresh disposable PostgreSQL cluster; 100 repository migrations applied successfully. After the earlier browser run was interrupted, Phase 64B completed a fresh full guarded Chromium run: **66 passed, 0 failed, 2 intentionally skipped, exit 0**. Both skipped cases ran in the dedicated production-bundle group, which passed **2/2**. The ordered run also completed dependent Iravya Procurement cases, Platform Admin billing, Buyer billing and responsive tests.

No written record identifying the authorized Razorpay merchant, Test Mode account, action scope, test window, limits, or cleanup authorization was present in the Phase 59–63 reports or local billing configuration. The Phase 64B request still asks that scope to be confirmed but does not supply it. Finance and tax approvals also remain absent. Therefore every external provider and staging operation remains **BLOCKED**. Razorpay Test Mode is **NO-GO**; Production is **NO-GO**.

## 2. Authorization and safety scope

| Prerequisite | Finding |
|---|---|
| External Test Mode authorization | The request states that approval was received, but no written approval reference, intended merchant/account alias, authorized actions, test window, limits, or owner is available in the inspected local reports — **BLOCKED / SCOPE NOT VERIFIED**. |
| Price and commercial-term approvals | Six values remain proposed candidates; no approved effective commercial records found — **MISSING**. |
| Finance/tax approval | GST applicability, supplier identity/GSTIN, issuer, numbering, jurisdiction, customer billing requirements and tax split remain unapproved — **MISSING**. |
| Test Mode credentials in approved secret storage | **NOT VERIFIED**. No secret values were read or printed. |
| Staging environment/webhook authorization | No staging access authorization or signed operational evidence found — **NOT VERIFIED**. |
| Synthetic test organizations/payment methods | Local isolated test fixtures are synthetic. No external customer/payment method was used. |
| Emergency disable and cleanup | Local gate behavior is covered by synthetic tests; staging exercise and operator cleanup runbook/evidence — **NOT VERIFIED**. |
| Live Mode / production | Remained disabled; no production access or deployment. |

### Operator-supplied webhook note

During this task, the operator provided a Razorpay Dashboard table snippet that reports one webhook configuration as **Enabled**, with “10 events” and timestamp **03 Nov 2026, 05:05:02 pm**. This was not independently opened or verified. The merchant account, Test/Live mode, URL reachability, event delivery meaning, signature-secret presence, and secret storage were not established. Do not treat this snippet as successful webhook delivery evidence or authorization for provider operations.

## 3. Six-plan verification

The local inventory remains `UNVERIFIED_CANDIDATE`, application `BIDMI`. Candidate gross amounts already contain the proposed tax component; no additional GST was applied in this phase.

| Mapping | Razorpay Plan ID | Expected gross INR / paise | Account / mode / provider result |
|---|---|---:|---|
| BASIC_MONTH | `plan_Tvc4oiPXLmRGAv` | ₹11,800 / 1,180,000 | **BLOCKED — not queried** |
| BASIC_YEAR | `plan_Tvc75n4yVR7qjF` | ₹1,41,600 / 14,160,000 | **BLOCKED — not queried** |
| BUSINESS_MONTH | `plan_Tvc97TN170jln4` | ₹23,600 / 2,360,000 | **BLOCKED — not queried** |
| BUSINESS_YEAR | `plan_TvcBEI2cTJOFAs` | ₹2,83,200 / 28,320,000 | **BLOCKED — not queried** |
| ENTERPRISE_MONTH | `plan_TvcE02k1frJswL` | ₹35,400 / 3,540,000 | **BLOCKED — not queried** |
| ENTERPRISE_YEAR | `plan_TvcGQZNV9Ss9Nc` | ₹4,24,800 / 42,480,000 | **BLOCKED — not queried** |

For all six, existence, intended merchant, Test Mode, INR amount, interval, BID MI allocation, uniqueness against other applications, and internal approved mapping/version are **NOT VERIFIED**. No plans were created or modified.

## 4. Six-plan checkout matrix

| Plan | Buyer selection through provider checkout | Payment verification, entitlement, invoice and billing history |
|---|---|---|
| BASIC monthly | **BLOCKED** — no approved price or authorized external Test Mode scope | **NOT RUN externally** |
| BASIC yearly | **BLOCKED** | **NOT RUN externally** |
| BUSINESS monthly | **BLOCKED** | **NOT RUN externally** |
| BUSINESS yearly | **BLOCKED** | **NOT RUN externally** |
| ENTERPRISE monthly | **BLOCKED** | **NOT RUN externally** |
| ENTERPRISE yearly | **BLOCKED** | **NOT RUN externally** |

Local fake-provider/domain/backend regression exercises server-side plan resolution, browser-input rejection, payment verification, webhook inbox/idempotency and entitlement gates. This is synthetic evidence and does not verify any provider plan or complete an external subscription/payment flow. Checkout was not enabled.

## 5. Payment and webhook results

| Scenario | Result | Evidence/limit |
|---|---|---|
| Full backend billing/provider regression | **PASS — local synthetic** | Included in 293/293 backend tests. |
| Webhook signature verification and raw-body handling | **PASS — local synthetic** | Backend regression covers signed ingress and rejection/gating behavior; no real Razorpay delivery was sent. |
| Duplicate/replayed webhook and payment handling | **PASS — local synthetic** | Backend regression covers durable inbox/payment idempotency. |
| Wrong plan/application, amount, tenant and provider state guards | **PASS where covered by local tests; external provider behavior NOT VERIFIED** | No Test Mode subscription was queried or created. |
| Subscription creation and provider payment authentication | **NOT RUN externally** | Blocked by authorization and commercial prerequisites. |
| Payment-to-invoice reconciliation | **Local synthetic technical tests only** | Invoice integration remains behind its disabled runtime gate; legal issuer/tax/numbering policy is missing. No authoritative invoice was issued in this phase. |
| Failure, retry, renewal, cancellation | **Local synthetic lifecycle coverage only** | Actual Razorpay mandate, retry, renewal and cancellation behavior **NOT VERIFIED**. |
| Secret leakage review | No credentials were inspected or logged during this task. Full deployed-log review **NOT VERIFIED**. |

## 6. GST invoice verification

- Existing integer-paise calculation and gross candidate plan values were exercised by backend tests; there was no double-GST addition in the local flow.
- The candidate gross prices are **proposed**, not approved. The actual tax applicability, classification, customer jurisdiction, place of supply, supplier GST identity, and IGST versus CGST/SGST treatment are unresolved.
- No Test Mode payment or invoice was issued. Invoice PDF, invoice numbering, authoritative issuer, customer/supplier tax details, PDF hash, and no-duplicate-invoice behavior were not independently verified against provider evidence in this phase.
- Missing tax/issuer policy must continue to prevent authoritative invoice issuance. Refund/credit-note policy and approved issuer/numbering behavior remain incomplete; no credit note was issued.

**GST invoice verdict: BLOCKED for authoritative issuance.** Technical calculation tests do not constitute tax approval or a compliant invoice.

## 7. Trial and subscription lifecycle

The full backend suite includes local coverage for trial enrollment/expiry restrictions, explicit approval before trial conversion, verified-payment requirements for paid access, subscription lifecycle transitions, cancellation, renewal/replay behavior and failed-payment access restrictions. These are **synthetic local tests**; no external 30-day trial or real conversion was tested. The 30-day card-free trial remains a proposal until Product, Finance and Legal approve eligibility, payment method requirements, expiry, conversion consent and no-auto-charge terms.

Actual recurring mandate authentication, provider pending authorization, payment retry, renewal, cancellation, upgrade/downgrade and refund behavior remain **NOT VERIFIED externally**. Refund reconciliation may be tested synthetically, but authoritative credit-note issuance remains blocked pending policy and issuer implementation.

## 8. Security and tenant isolation

The backend regression passed application billing tests alongside repository isolation tests. The completed browser portion includes Buyer/Vendor/Platform role-boundary route checks. Because the browser suite was interrupted, it does not provide complete Phase 64 UI authorization coverage. Cross-tenant invoice download, another application's provider subscription, unauthorized platform billing action, and provider merchant mismatch were not exercised against staging. No destructive or shared-environment security tests were run.

## 9. Browser and backend regression totals

### Backend

| Check | Result |
|---|---|
| `backend` full isolated suite (`npm test`) | **293 passed, 0 failed, 0 skipped; exit 0** |
| Disposable database | Fresh PostgreSQL cluster; **100 migrations applied**; test runner shut it down and removed its temporary cluster. |
| Initial direct unit batch | Exit 1 because sandbox denied local test-listener binds (`EACCES`). The guarded isolated backend suite was then run through the approved host-side boundary and passed. The initial failed attempt is not counted as a pass. |

### Guarded Chromium

The final full `node test/run-phase31-authenticated-browser.mjs` run used a fresh disposable PostgreSQL database, synthetic identities, fake email transport and one Chromium worker. It completed all configured groups in their expected order; all 100 migrations applied; runner exit **0**.

| Group | Passed | Failed | Skipped |
|---|---:|---:|---:|
| Registration/outbox | 1 | 0 | 0 |
| Authenticated Buyer/Vendor/Platform | 7 | 0 | 1 |
| Authenticated route smoke | 8 | 0 | 0 |
| Buyer RFQ/PO UI lifecycle | 1 | 0 | 0 |
| Standard Procurement workflow | 5 | 0 | 0 |
| Iravya Vendor/offer/PO lifecycle | 6 | 0 | 0 |
| Iravya mixed-award delivery completion | 1 | 0 | 0 |
| Pricing/public plans | 2 | 0 | 0 |
| Vendor portal/viewport/auth flows | 19 | 0 | 1 |
| Buyer/Admin billing management | 12 | 0 | 0 |
| Platform plan management | 1 | 0 | 0 |
| Synthetic Test Mode activation guard | 1 | 0 | 0 |
| Production bundle browser cases | 2 | 0 | 0 |
| **Full guarded total** | **66** | **0** | **2** |

The two skips are the production-bundle-only cases omitted in the authenticated-local and vendor-portal groups; both ran and passed in the final 2/2 production bundle group. The separate production-only selector also passed 2/2. Responsive coverage includes billing at desktop/tablet/mobile, pricing breakpoints, and Buyer/Vendor/Iravya Vendor login at five viewport sizes. Basic keyboard focus and the billing invoice-download affordance passed; the invoice response was synthetic, so this does not establish a live or stored legal invoice download.

### Focused runs and fixture-dependent attempt

These focused group totals are separate runs and are not added to the full-suite total above:

- Standard Procurement: **5/5**.
- Platform Test Mode controls plus authenticated setup: **8 passed, 0 failed, 1 intentional production-only skip**.
- Platform plan management plus authenticated setup: **8 passed, 0 failed, 1 intentional production-only skip**.
- Buyer billing plus authenticated setup: **19 passed, 0 failed, 1 intentional production-only skip**.
- Iravya PO lifecycle: **6/6**.
- Production bundle-only: **2/2**.

An initial standalone `iravya-mixed-award` selector run failed **0 passed / 1 failed, exit 1** because it expected issued POs created by the preceding Iravya PO lifecycle test, which was excluded from that fresh isolated run. This was a fixture dependency, not a product defect: the complete harness, which ran the PO setup first and preserved the same disposable database, passed the mixed-award test **1/1**. The standalone failure is retained here and was not counted as an application defect.

The first Phase 64 full browser invocation was interrupted before completion and its isolated PostgreSQL cluster was confirmed stopped and removed. Phase 64B's final full run completed and cleaned its own disposable cluster. Two other stopped `.phase31-pg-*` directories were present after the run, with identifiers not created by this continuation; they were left untouched.

### Other requested checks

No runtime code changed in Phase 64/64B. The full backend suite and guarded production frontend build ran successfully through their existing harnesses. Release preflight was rerun (see Section 11). Additional standalone TypeScript, Prisma validation, lint and backend production-build commands were not rerun in Phase 64B; prior results are not substituted for those checks.

## 10. Staging operations

No authorized staging/server access was provided or used.

| Check | Status |
|---|---|
| Deployed revision and database migration state | **NOT VERIFIED** |
| Razorpay account and Test Mode configuration | **NOT VERIFIED** |
| HTTPS webhook routing and raw-body signature configuration | **NOT VERIFIED**; operator snippet is not independent verification |
| Webhook secret storage/rotation | **NOT VERIFIED** |
| Private invoice storage and access control | **NOT VERIFIED** |
| Invoice worker, retry queue, monitoring and alerts | **NOT VERIFIED** |
| Backup/restore evidence | **NOT VERIFIED** |
| Emergency checkout disable and cleanup on staging | **NOT VERIFIED** |

## 11. Release preflight

`npm run release:preflight` was rerun after the final browser run and exited **1**, with `ready: false` and 29 checks: **1 VALID** (`liveModeDisabled`), **1 DISABLED** (`emailWorkerApprovalAndConfig`), and **27 MISSING**. Missing items include Test Mode and approval, all six approved plan rows and mapping, commercial terms, tax/invoice/entitlement approvals, checkout/cancellation gates, webhook signing, backup/restore, migration, deployment/monitoring and provider-plan existence evidence. No gate was bypassed.

## 12. Remaining blockers and owner actions

1. **Finance/CFO:** provide auditable approval/effective records for all six prices, intervals, trial, renewal, cancellation, retries and plan-change terms.
2. **Tax owner/advisor + Finance:** approve tax applicability, rate/classification, jurisdiction, supplier GST identity, customer billing requirements, tax split, refunds and credit-note rules.
3. **Legal + Finance:** name the invoice issuer; approve numbering, retention and invoice responsibility.
4. **Razorpay account owner:** provide written authorization reference identifying merchant/account alias, explicit Test Mode, permitted read-only/write actions, test window, synthetic customer/payment limits, and cleanup/disable procedure. Then independently verify six existing plans before any subscription write.
5. **Infrastructure/Security:** authorize scoped staging inspection and provide deployed revision, migration, secret-store, webhook-routing, invoice-storage, worker, alert, backup/restore and disable-procedure evidence.
6. **QA/Platform Admin:** guarded Chromium regression is complete for this phase: 66 passed, 0 failed, 2 intentional skips, with both skip-equivalent cases passed in the dedicated production-bundle group. Retain the run artifacts; no browser rerun is currently outstanding.
7. After external authorization, commercial and tax prerequisites are approved, run the provider plan and first-payment matrix while keeping provider evidence separate from synthetic tests. Rerun release preflight; keep Live Mode and Production disabled.

## 13. Final verdicts

| Area | Verdict |
|---|---|
| Local backend | **PASS — 293/293** |
| Local browser | **PASS — 66 passed, 0 failed, 2 intentional skips; both passed in dedicated production-bundle run** |
| Six Razorpay plans | **BLOCKED / NOT VERIFIED** |
| External payment and webhook lifecycle | **BLOCKED / NOT RUN** |
| GST invoice policy/issuance | **BLOCKED** |
| Trial and lifecycle | **PASS for selected synthetic backend behavior; external behavior NOT VERIFIED** |
| Staging | **NOT VERIFIED** |
| Razorpay Test Mode | **NO-GO** |
| Production | **NO-GO** |
