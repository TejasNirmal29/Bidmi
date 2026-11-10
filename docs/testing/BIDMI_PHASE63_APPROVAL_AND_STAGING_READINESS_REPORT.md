# BID MI Phase 63 — Approval and Staging Readiness

**Assessment date:** 2026-11-03  
**Scope:** Local approval/readiness evidence and guarded browser checks. No Razorpay API/Dashboard operations, server access, deployment, checkout enablement, or Live Mode operations were performed.

## Verdicts

| Area | Verdict | Evidence |
|---|---|---|
| Local application | **PARTIAL** | Focused billing and browser checks pass; application-wide backend suite was not rerun for this phase. |
| Local browser regression | **PASS for executed focused cases; coverage remains partial** | 23 passed, 0 failed, 1 intentional focused-selector skip across Phase 63 focused runs; production bundle 2/2 passed. |
| Commercial/tax approval | **BLOCKED** | Prices remain proposals; tax, invoice, trial, renewal and cancellation decisions are not approved. |
| Six provider plans | **NOT VERIFIED** | IDs and expected values are local candidates only; no provider account access or external authorization. |
| Staging/server | **NOT VERIFIED** | No authorized server access. |
| Razorpay Test Mode | **NO-GO** | Commercial approvals and provider/environment evidence missing. |
| Production | **NO-GO** | Test Mode, tax/invoice policy, deployment and operational evidence remain outstanding. |

## A. Commercial and tax approval matrix

The following are **proposed** subscription values. Gross amounts include the proposed 18% GST component for candidate-plan matching; neither the prices nor the tax treatment are approved for customer billing. Do not promote them into approved configuration.

| Tier / interval | Proposed base | Proposed GST component | Proposed gross | Owner | Required decision / status |
|---|---:|---:|---:|---|---|
| BASIC monthly | ₹10,000 | ₹1,800 | ₹11,800 | Finance/CFO | Approve base, term price, tax treatment and effective date — **MISSING** |
| BASIC yearly | ₹1,20,000 | ₹21,600 | ₹1,41,600 | Finance/CFO | Same — **MISSING** |
| BUSINESS monthly | ₹20,000 | ₹3,600 | ₹23,600 | Finance/CFO | Same — **MISSING** |
| BUSINESS yearly | ₹2,40,000 | ₹43,200 | ₹2,83,200 | Finance/CFO | Same — **MISSING** |
| ENTERPRISE monthly | ₹30,000 | ₹5,400 | ₹35,400 | Finance/CFO | Same — **MISSING** |
| ENTERPRISE yearly | ₹3,60,000 | ₹64,800 | ₹4,24,800 | Finance/CFO | Same — **MISSING** |

| Approval topic | Accountable owner(s) | Missing decision/evidence |
|---|---|---|
| GST applicability, classification, rate, customer jurisdiction/place of supply, and IGST vs CGST/SGST | Authorized Tax owner/advisor + Finance | Written rules, exemptions and required customer data — **MISSING** |
| Supplier legal name, registered address and GSTIN | Legal + Finance | Verified supplier identity and tax registration — **MISSING** |
| Authoritative invoice issuer (BID MI entity or Razorpay) | Finance + Legal | Issuer decision and responsibility split; avoid duplicate tax invoices — **MISSING** |
| Invoice number series, effective date and retention | Finance + Legal | Approved series, uniqueness/continuity and retention policy — **MISSING** |
| Customer billing name/address/GSTIN requirements | Tax/Legal + Product | Required fields, validation and place-of-supply evidence — **MISSING** |
| Refunds, partial refunds and credit notes | Finance + Legal + Tax | Reconciliation, adjustment and credit-note numbering/tax policy — **MISSING** |
| 30-day trial | Product + Finance + Legal | Eligibility, one-per-organization rule, card requirement, expiry and conversion; no automatic charge absent authorization — **MISSING** |
| Renewal, cancellation, failed-payment retries and mandate authentication | Finance + Payment Compliance/Legal | Customer terms, retry/grace policy, cancellation effect and supported recurring-payment authentication — **MISSING** |

Until these decisions are approved and recorded, proposal prices remain unavailable for checkout and invoice issuance must remain gated. No legal or regulatory conclusion is inferred here.

## B. Six Razorpay provider-plan candidates

The local inventory at `backend/src/modules/billing/domain/razorpay-plan-candidates.mts` labels each row `UNVERIFIED_CANDIDATE`, application `BIDMI`, currency `INR`, and stores amounts in paise. Gross provider amounts already include the proposed GST; **do not add GST again**. Local values are not evidence that a plan exists in the intended merchant account or Test Mode.

| Mapping | Candidate ID | Expected gross (INR) | Expected gross (paise) | Provider result |
|---|---|---:|---:|---|
| BASIC_MONTH | `plan_Tvc4oiPXLmRGAv` | ₹11,800 | 1,180,000 | **NOT VERIFIED** |
| BASIC_YEAR | `plan_Tvc75n4yVR7qjF` | ₹1,41,600 | 14,160,000 | **NOT VERIFIED** |
| BUSINESS_MONTH | `plan_Tvc97TN170jln4` | ₹23,600 | 2,360,000 | **NOT VERIFIED** |
| BUSINESS_YEAR | `plan_TvcBEI2cTJOFAs` | ₹2,83,200 | 28,320,000 | **NOT VERIFIED** |
| ENTERPRISE_MONTH | `plan_TvcE02k1frJswL` | ₹35,400 | 3,540,000 | **NOT VERIFIED** |
| ENTERPRISE_YEAR | `plan_TvcGQZNV9Ss9Nc` | ₹4,24,800 | 42,480,000 | **NOT VERIFIED** |

### Read-only operator procedure (only after explicit authorization)

1. Use the intended merchant's Razorpay Dashboard and visibly select **Test Mode**. Record a non-secret merchant/account alias, operator, UTC time, and authorization reference.
2. Search each exact Plan ID above. Open details only; do not create, edit, enable, or delete plans.
3. Capture provider evidence showing exact Plan ID, amount in paise, INR currency, billing period/interval and merchant account/mode. Preserve the Dashboard export or screenshots in the approved evidence store and record artifact hashes.
4. Compare the six results to the table and approved internal commercial policy. Confirm each provider ID is unique across BID MI mappings and not allocated to Visit MI, Support MI, or another application.
5. Record per mapping: `FOUND / MISSING / MISMATCH`, observed amount/currency/period, evidence artifact/hash, operator and timestamp. Redact credentials and customer information.
6. Stop on account, mode, amount, interval, ownership, or uniqueness mismatch. Do not promote candidate rows into approved mappings as part of this read-only verification.

No provider checks were performed in Phase 63. All six remain **NOT VERIFIED**.

## C. Local browser verification

All executed application browser cases used the repository's isolated browser harness, disposable PostgreSQL, synthetic records and local/fake dependencies. No external provider or shared database was used.

| Run | Result | Coverage/evidence |
|---|---:|---|
| Production-bundle-only selector, final run | **2 passed, 0 failed, 0 skipped** | Authenticated Buyer session and secure generic login behavior against production bundle. |
| Buyer/admin authenticated focused group | **7 passed, 0 failed, 1 skipped** | The skipped case is the separately selected production-bundle case, run in the dedicated 2/2 run above. |
| Billing-management focused group | **12 passed, 0 failed, 0 skipped** | Disabled checkout/no checkout POST for synthetic trial; desktop/tablet/mobile billing layout and keyboard focus; synthetic invoice row and download affordance; existing billing interactions. Invoice bytes and record in this UI case are intercepted synthetic data, not proof of server invoice issuance. |
| Public plans/pricing focused group | **2 passed, 0 failed, 0 skipped** | Responsive structure at 1920/1440/1024/768/375 widths, draft price suppression and public plan selection. |
| **Phase 63 focused total** | **23 passed, 0 failed, 1 skipped** | Production case is separately accounted for above. |

One initial production-bundle selector attempt executed zero tests because the harness's outer selector condition excluded that focus. This false-green behavior was fixed: the selector now enters the production-bundle block and throws if it completes without executing its guarded case. The final dedicated run executed and passed both cases. `node --check backend/test/run-phase31-authenticated-browser.mjs` passed after the final guard was added.

### Browser gap status

- Trial checkout unavailable and no checkout request: **VERIFIED locally**.
- Trial expiry restrictions and trial-to-paid conversion while gates remain disabled: focused domain/service regression **VERIFIED** (see backend section); full UI expiry journey **NOT TESTED**.
- Billing page responsive desktop/tablet/mobile and keyboard focus: **VERIFIED** by browser cases.
- Basic automated accessibility assertions and responsive plan structure/draft-price suppression: **VERIFIED** by focused browser cases. A full WCAG audit and screen-reader testing were **NOT TESTED**.
- Invoice download affordance: **VERIFIED with synthetic browser response**; real persisted-PDF download/auth is supported by prior Phase 61 local integration evidence, not rerun in this phase.
- Cross-tenant invoice download denial: **NOT TESTED in Phase 63 browser**; do not infer from the UI mock. Existing backend authorization controls remain subject to dedicated integration evidence.
- Six actual approved plan cards and monthly/yearly display with approved amounts: **NOT TESTED / BLOCKED**, because current prices are drafts and the UI suppresses draft amounts. The existing UI presents tier cards and an interval control; this phase did not change that design.
- Razorpay checkout/payment flows: **NOT TESTED**; external operations were not authorized and local gates remain disabled.

### Focused backend verification

- Billing domain/service unit tests: **21/21 passed**, 0 failed/skipped. Covered entitlement access including expired-trial restriction, subscription state transitions, trial enrollment/conversion approval requirements, and checkout gate behavior.
- Disposable-PostgreSQL lifecycle suite: **4/4 passed**, 0 failed/skipped; fresh isolated database applied 100 repository migrations. Covered trial expiry transition, synthetic tenant-scoped email outbox delivery and duplicate idempotency.
- Combined focused backend total: **25 passed, 0 failed, 0 skipped**.
- Phase 63 did **not** rerun the full backend suite. Phase 62's 35/35 focused billing/provider checks and earlier full-suite results are historical baselines, not Phase 63 results.

Frontend ESLint passed for the touched billing and plan E2E specs. Harness JavaScript syntax check passed. Runtime application code was not changed in this phase; TypeScript, Prisma validation and production builds were not rerun. The existing full backend regression was not rerun because changes were confined to test harness/specs and readiness documentation.

## D. Staging readiness checklist

No authorized server access was available or used. Every staging/server item below is **NOT VERIFIED**, not inferred from local source or environment files.

| Staging evidence | Status | Required evidence / owner |
|---|---|---|
| Deployed Git revision and artifact identity | **NOT VERIFIED** | Infrastructure operator supplies deployed commit/image digest and compares with tested revision. |
| Database schema and migration status | **NOT VERIFIED** | Read-only staging migration status and schema version from authorized operator. |
| Correct Razorpay merchant and Test Mode | **NOT VERIFIED** | Billing operator records account alias and Test Mode evidence; no secrets. |
| HTTPS webhook endpoint and routing | **NOT VERIFIED** | Infrastructure verifies TLS, route and staging delivery path without sending provider events absent authorization. |
| Secret storage, access policy and rotation | **NOT VERIFIED** | Security/Infrastructure evidence of isolated Test Mode credentials and webhook secret storage/rotation. Never paste secret values into report. |
| Private durable invoice storage | **NOT VERIFIED** | Infrastructure verifies access controls, durability, retention, encryption and retrieval. |
| Invoice reconciliation worker/scheduling | **NOT VERIFIED** | Operations verifies worker deployment, schedule, health and safe retry behavior. |
| Retry monitoring and alerts | **NOT VERIFIED** | Operations supplies alert route, dashboards and a reviewed failure/recovery exercise. |
| Backup and restore | **NOT VERIFIED** | Database/storage owners provide recent backup evidence and isolated restore validation. |
| Emergency checkout disable procedure | **PARTIALLY VERIFIED LOCALLY** | Existing Platform Admin Test Mode disable control blocks new checkout while preserving existing subscription/payment reconciliation. Staging access, operator permissions, runbook and timed exercise are **NOT VERIFIED**. |

## E. Release preflight

`npm run release:preflight` was run locally and exited **1**. The report returned `ready: false` across **29 checks**: 1 `VALID` (`liveModeDisabled`), 1 `DISABLED` (`emailWorkerApprovalAndConfig`), and 27 `MISSING`. Missing checks include Razorpay Test Mode and approval, six approved plan records and six-plan mapping, commercial policy, billing intervals/terms/trial/renewal/cancellation, tax and subscription tax collection, invoice and plan-change policy, entitlement policy, checkout/cancellation gates, webhook signing, backup/restore, migration/deployment/monitoring evidence and provider-plan existence. The failing exit is expected and is retained; no gate was bypassed.

## F. Exact next actions

1. **Finance/CFO:** approve or revise all six base/gross prices, billing intervals, effective date, renewal, cancellation, retry and trial commercial terms in an auditable decision record.
2. **Tax owner/advisor + Finance:** approve applicability, classification, jurisdiction/place-of-supply, exemptions, supplier details, customer billing/GSTIN requirements, tax split and refund/credit-note treatment.
3. **Legal + Finance:** choose authoritative invoice issuer, approve numbering/retention and confirm who issues the customer tax invoice.
4. **Authorized Razorpay account owner:** provide explicit written Test Mode read-only verification authorization and intended merchant account. Then complete the procedure in Section B and retain evidence; do not create or alter plans.
5. **Infrastructure/Security:** grant scoped read-only staging access or provide signed evidence for deployed revision, migration status, HTTPS webhook route, secret controls, invoice storage, worker, monitoring, backup/restore and disable runbook.
6. **Product/QA:** after approved catalog and staging setup exist, run the full six-plan approved-price UI journey, trial-expiry browser flow, real authorized invoice-download authorization checks and cross-tenant denial tests using synthetic organizations.
7. Rerun release preflight. Keep checkout and invoice issuance disabled until all required evidence is accepted; keep Live Mode disabled.

## Final release decision

**Razorpay Test Mode: NO-GO. Production: NO-GO.** Local focused checks provide useful evidence but do not establish provider plan ownership, approved pricing/tax treatment, staging deployment, external payment behavior, invoice legal compliance, or production operations readiness.
