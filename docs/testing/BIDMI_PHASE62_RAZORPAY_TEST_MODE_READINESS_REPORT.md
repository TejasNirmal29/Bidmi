# BID MI Phase 62 — Razorpay Test Mode Readiness

**Audit date:** 2026-11-03  
**Scope:** Local source, fake-provider/unit checks, and guarded Playwright against disposable PostgreSQL. No Razorpay API/Dashboard calls, shared/production database access, deployment, or Live Mode activity occurred.

## Verdicts

| Area | Verdict | Evidence / limit |
|---|---|---|
| Local application | **PARTIAL / locally verified** | Focused billing, signature, checkout ownership, mapping, tax arithmetic and reconciliation-scope tests passed. Phase 61 full backend baseline was 293/293; it was not rerun in Phase 62. |
| Browser E2E | **PARTIAL** | Fresh guarded Buyer/admin run: 17 passed, 0 failed, 1 skipped. Fresh Platform Test Mode run: 8 passed, 0 failed, 1 skipped. Both skips are the production-bundle case excluded by focused selectors. Responsive and several financial UI cases remain untested. |
| Six provider plans | **BLOCKED** | Six candidate IDs and proposed gross amounts are present locally and unit-checked. Merchant account, Test Mode, provider metadata, and approved internal mappings were not independently verified. |
| GST invoice policy | **BLOCKED** | Invoice lifecycle and gross-to-tax-snapshot mechanics exist locally; approved tax applicability/jurisdiction, issuer and invoice policy are missing. Invoice integration remains disabled. |
| Test Mode credentials | **BLOCKED** | Status-only preflight reports provider readiness/approval missing. No credential values were printed or sent. |
| Webhook | **BLOCKED externally** | Local signature, raw-body, duplicate/replay and retry tests pass. HTTPS staging route, provider account configuration and signing-secret ownership are not verified. |
| Payment-to-invoice lifecycle | **PARTIAL** | Phase 61 disposable-PostgreSQL test passed payment reconciliation, invoice idempotency, PDF/hash and authorized history/download. No external verified payment was made; the integration gate remains off. |
| Application/tenant isolation | **PARTIAL / local checks pass** | Phase 62 checked checkout tenant ownership, BID MI reconciliation scope, and non-mutation of Iravya Procurement subscription state. Phase 61 wrong-plan webhook quarantine and tenant-isolated invoice access passed. Visit MI/Support MI provider records were not externally inspected. |
| Server | **NOT VERIFIED** | No authorized deployment/server access was available in this audit. |
| Production | **NO-GO** | Commercial/tax approvals, provider verification, server and operational evidence are outstanding. |

## Six candidate mappings

These are operator-supplied **unverified candidates**, not approved prices or provider evidence. Amounts are gross INR/paise and already include the proposed GST component; no second tax was added in the local arithmetic tests.

| Mapping | Gross INR | Candidate Razorpay Plan ID | Local status |
|---|---:|---|---|
| BASIC Monthly | ₹11,800 | `plan_Tvc4oiPXLmRGAv` | UNVERIFIED_CANDIDATE |
| BASIC Yearly | ₹1,41,600 | `plan_Tvc75n4yVR7qjF` | UNVERIFIED_CANDIDATE |
| BUSINESS Monthly | ₹23,600 | `plan_Tvc97TN170jln4` | UNVERIFIED_CANDIDATE |
| BUSINESS Yearly | ₹2,83,200 | `plan_TvcBEI2cTJOFAs` | UNVERIFIED_CANDIDATE |
| ENTERPRISE Monthly | ₹35,400 | `plan_TvcE02k1frJswL` | UNVERIFIED_CANDIDATE |
| ENTERPRISE Yearly | ₹4,24,800 | `plan_TvcGQZNV9Ss9Nc` | UNVERIFIED_CANDIDATE |

The local candidate tests verify six unique IDs, INR gross paise, monthly/yearly keys, and the proposed inclusive split. The Platform browser fixture verifies all six mapping slots are represented and keeps checkout disabled without independent provider evidence. The current status-only release preflight reports all six approved plan mappings and provider Plan ID existence evidence as **MISSING**. No candidate was promoted or recreated.

## Work performed and defects addressed

- **High test-integrity defect:** the test-mode readiness calculation did not distinguish a provider-verification audit row marked synthetic from independent provider evidence. Synthetic evidence could therefore make the local fixture report credential verification. The readiness calculation now rejects that marker; unit and guarded browser regressions confirm checkout remains disabled.
- **Low UI copy defect:** Buyer billing help text claimed invoice PDFs could not be downloaded although issued PDFs have an authorized download action. Copy now describes the actual issued-document rule; the browser test asserts the corrected message.
- Updated the synthetic Platform Test Mode browser scenario to assert that six locally valid fixture mappings still cannot enable checkout when provider evidence is synthetic. No provider calls are made by that test.
- Updated the billing-management browser assertion from four mapping slots to all six keys.
- Fixed misleading Buyer billing help text: it no longer claims invoice downloads are unavailable when an issued PDF can be downloaded, and now explains that download appears only after secure PDF issuance.
- Fixed the guarded Playwright harness environment allowlist for `PLAYWRIGHT_BROWSERS_PATH`; added `RAYON_NUM_THREADS` pass-through so the caller can bound native Rolldown workers.
- Root cause of initial browser failures: Playwright inherited a sandbox `LOCALAPPDATA` cache path that did not contain the installed browser; after supplying the installed host browser cache, Rolldown spawned more native workers than available memory and failed with OOM. With the verified cache path and `RAYON_NUM_THREADS=1`, the fresh disposable browser runs completed. No timeout or assertion was weakened.

## Verification evidence

| Check | Result | Exit / notes |
|---|---:|---|
| Focused billing/provider unit batch | **35 passed, 0 failed, 0 skipped** | First sandbox run: 33 passed / 2 loopback `EACCES` failures, exit 1. A final full rerun under the approved host-side boundary passed all 35 in one command, exit 0. |
| Fresh Buyer/Admin guarded Chromium | 17 passed, 0 failed, 1 skipped | Runner totals: `{"passed":17,"failed":0,"skipped":1}`; successful run exited 0. The focused selector excludes the production-bundle-only test. |
| Fresh Platform Test Mode guarded Chromium | 8 passed, 0 failed, 1 skipped | Runner totals: `{"passed":8,"failed":0,"skipped":1}`; successful run exited 0. Synthetic verification was rejected; enable remained disabled. |
| BID MI Core vs Iravya Procurement isolation integration | 1 passed, 0 failed, 0 skipped | Fresh disposable PostgreSQL, all 100 checked-in migrations applied; runner exit 0. Core cancellation did not mutate the Iravya Procurement subscription. |
| Backend TypeScript | PASS | `npm run typecheck`; no diagnostics. |
| Backend production build | PASS | `npm run build:production`; exit 0. |
| Frontend relevant ESLint files | PASS | Buyer Billing and the two billing Playwright specs; exit 0. |
| Frontend production build | PASS | `RAYON_NUM_THREADS=1 npm run build:prod`; 4,049 modules transformed; exit 0. |
| Prisma validation | PASS | `npx prisma validate`; schema valid. |
| Release preflight | **BLOCKED / expected exit 1** | Status-only output: `liveModeDisabled=VALID`; `razorpayTestMode`, six approved mappings, commercial/trial/renewal/cancellation/tax/invoice/entitlement approvals, checkout, webhook signing, backup/restore, migration, deployment/monitoring and provider existence evidence are MISSING; email worker approval/config is DISABLED. `ready=false`. |
| Phase 61 full backend baseline | PASS, historical | 293/293, exit 0, as reported in the Phase 61 evidence document; not rerun in Phase 62. |

Browser skip accounting: each focused run reports one intentional selector skip for the separate production-bundle case. The Buyer rerun after the copy correction passed all 10 billing-management tests, including the issued-PDF guidance assertion. Production-bundle browser behavior was **not tested in Phase 62**. The first explicit-cache browser attempt failed from host memory exhaustion; the bounded reruns passed. No full guarded Chromium suite was run.

## Readiness gaps

### Commercial, tax and invoice policy

Finance and the tax owner must provide approved versioned price/interval mappings and approvals for each of the six prices; tax applicability and classification; place-of-supply rules and CGST/SGST versus IGST treatment; supplier legal identity/address/GSTIN; customer billing-data requirements; authoritative invoice issuer; invoice numbering series/effective date; renewal, cancellation and trial terms; and refund/credit-note rules. Configure only the approved effective policy records. Keep `BILLING_INVOICE_INTEGRATION_ENABLED` and customer checkout disabled until these values are approved and independently checked.

### Razorpay and infrastructure operator inputs

Before any external operation, record explicit written Test Mode authorization, an authorized test window/actions/limits, the correct merchant account and Test Mode confirmation, secure Test Mode credentials in secret storage, evidence for each of the six Plan IDs (account, mode, INR amount, interval and uniqueness), and an authorized HTTPS staging webhook URL with signing secret. Provision synthetic Buyer organizations and payment methods, approved invoice policy, webhook routing, durable private invoice storage, retry worker, monitoring/alerts, backup/restore evidence, and a disable/rollback procedure. Never reuse these inputs for Live Mode.

### Remaining test coverage

- No external Razorpay call or payment/webhook lifecycle was attempted or authorized.
- No production-bundle-only browser case, mobile/tablet responsive audit, keyboard/accessibility audit, invoice PDF click/download browser case, or actual approved six-card GST breakdown was run. Draft candidate prices remain unavailable for checkout.
- Trial browser coverage verifies a synthetic currently active trial and expiry timestamp, not elapsed-expiry restriction or paid conversion policy.
- No refund/credit-note issuance tests were run because approved accounting/tax policy and authoritative issuer rules remain absent.
- No server revision, deployment, webhook route, database schema, worker, storage, monitoring, backup or restore state was verified.

## Operator actions to unblock Test Mode

1. Finance approves all six base/gross prices, billing intervals, renewal/cancellation/trial terms, and recurring-payment policy.
2. Tax owner approves the tax and invoice policies listed above, including jurisdiction handling and refund adjustments.
3. Platform Admin records the approved versioned mappings; infrastructure operator configures isolated Test Mode credentials and private secret storage.
4. Razorpay account operator independently verifies each supplied Plan ID in the correct merchant Test Mode account; do not recreate plans.
5. Infrastructure operator verifies the authorized HTTPS staging webhook route, signature-secret configuration, invoice storage, worker, monitoring and recovery evidence.
6. The authorized operator records the explicit external-test authorization window, synthetic identities/payment methods, limits and disable procedure.
7. Rerun preflight, full guarded Chromium and production-bundle browser cases. Only then consider separately enabling authorized Test Mode; keep Live Mode disabled.

**External Test Mode decision: NO-GO / BLOCKED. Production decision: NO-GO.**
