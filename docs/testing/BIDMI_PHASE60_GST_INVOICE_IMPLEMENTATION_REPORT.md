# BID MI Phase 60 — GST Invoice Foundation Report

**Date:** 2026-11-03  
**Scope:** Local application and disposable PostgreSQL only. No production database, deployment, Razorpay API, or Live Mode access was used.

## Summary and verdicts

- **Invoice foundation:** Implemented and locally verified behind policy/configuration gates. The invoice issuer is not enabled in the payment webhook path because issuer, numbering, tax, and jurisdiction decisions are still unapproved.
- **Six plan calculations:** Verified using integer paise arithmetic. The six Razorpay IDs remain unverified candidates and are not approved database mappings.
- **Razorpay Test Mode:** **BLOCKED**. No external calls were made; merchant account, credentials, plan ownership, commercial approvals, webhook secret, and authorization were not verified.
- **Server:** **NOT VERIFIED**. No authorized server access was available in this task.
- **Production:** **NO-GO**. Legal invoice/tax policy, refund/credit-note handling, private storage operations, external Test Mode verification, and release evidence remain open.

## Existing functionality reused

- Existing `BillingInvoice` with tenant and subscription relations, unique payment reference, invoice status, and billing/tax JSON snapshots.
- Existing successful `PaymentTransaction` persistence after provider signature, subscription ownership, and amount checks.
- Existing six gross-price candidate mappings and inclusive GST split helper. Candidate plan amounts already include proposed GST; the invoice path splits the verified gross charge and does not add a second 18% charge.
- Existing organization billing profile fields, tenant-scoped invoice history, billing API, audit log, and Buyer Billing page.
- Existing checkout and release-preflight gates remain disabled for invoice/tax readiness. No commercial or approval gate was weakened.

## Implemented changes

- Added an additive migration with PDF storage key/hash, issuance lease and retry metadata, issued-document consistency checks, and a database trigger that rejects changes to invoice tenant/payment identity, number, monetary fields, tax breakdown, or billing snapshot after persistence.
- Added repository operations that revalidate a persisted successful BID MI subscription payment against its tenant, approved immutable plan-price version, currency, and amount; create one draft per provider payment; acquire an expiring issuance lease; and finalize issuance with an audit record in the same transaction.
- Added fail-closed invoice policy and jurisdiction interfaces. The injected resolver must return an approved classification, place of supply, and IGST or CGST/SGST treatment. No geography or tax treatment is inferred.
- Added exact-paise inclusive GST splitting. For a ₹11,800 gross charge the evidence is base ₹10,000 + GST ₹1,800 = total ₹11,800. Across the six candidate prices, all gross totals match their base-plus-tax splits; GST is not charged a second time.
- Added PDF rendering from the immutable snapshot and a private filesystem store that uses restrictive permissions, atomic create-if-absent, and SHA-256 verification. Failed PDF/storage/finalization leaves a retryable draft. Retry uses the same invoice number, snapshot, and document key.
- Added tenant-authorized invoice download. It only serves ISSUED/PAID rows, checks the document hash, and returns safe not-found/unavailable responses rather than regenerating missing PDFs.
- Buyer billing history displays recorded taxable base, GST, total, status, and a download action only when a persisted document is available. Blob URL cleanup is deferred so the browser can begin the download.
- Updated the isolated test runner to execute test files one at a time after captured full-suite runs showed Node worker processes crashing with V8 out-of-memory errors under parallel execution. No tests were skipped or weakened.
- Updated the migration safety audit for the new 99th migration.

## GST calculation evidence

Amounts are INR paise. These figures verify arithmetic only and do not establish tax applicability or Finance approval.

| Candidate mapping | Base | GST 18% | Gross candidate |
|---|---:|---:|---:|
| BASIC monthly | ₹10,000 | ₹1,800 | ₹11,800 |
| BASIC yearly | ₹1,20,000 | ₹21,600 | ₹1,41,600 |
| BUSINESS monthly | ₹20,000 | ₹3,600 | ₹23,600 |
| BUSINESS yearly | ₹2,40,000 | ₹43,200 | ₹2,83,200 |
| ENTERPRISE monthly | ₹30,000 | ₹5,400 | ₹35,400 |
| ENTERPRISE yearly | ₹3,60,000 | ₹64,800 | ₹4,24,800 |

The calculator uses integer arithmetic and the existing rounding rule. Inclusive split tests also cover inter-state IGST and intra-state CGST/SGST examples; production jurisdiction and component treatment still require an approved tax resolver.

## Payment reconciliation and failure behavior

- Only a persisted SUCCEEDED payment joined to a Core organization subscription and approved matching price can be invoiced.
- One invoice is enforced per payment by the existing unique payment constraint; duplicate issuance returns the existing record.
- Concurrent issuance uses a lease. Snapshot/amount/tenant conflicts fail closed. Final ISSUED state and `CORE_INVOICE_ISSUED` audit log commit atomically.
- If PDF rendering or storage succeeds only partially, the draft remains retryable. Create-if-absent storage prevents replacement with different PDF bytes. Missing documents are not reconstructed by download.
- Failed/unverified and mismatched payments are rejected before draft creation. An organization other than the payment owner is rejected. The database relation is to Core `OrganizationSubscription`; Iravya Procurement uses separate subscription records.
- **Not implemented:** Razorpay refund-event ingestion and credit-note reconciliation. There is no approved credit-note policy or issuer flow, so refunds cannot produce an authoritative tax adjustment through this foundation.
- **Not wired/enabled:** No production webhook or checkout caller invokes the issuer. This avoids treating the technical test policy as Finance or tax approval and preserves current checkout blocking.

## Verification evidence

| Check | Result | Exit |
|---|---:|---:|
| Full guarded backend suite, fresh disposable PostgreSQL, all migrations applied | 290 passed, 0 failed, 0 skipped | 0 |
| Focused billing tax and invoice service tests | 13 passed, 0 failed | 0 |
| Focused PostgreSQL invoice integration after immutability trigger | 1 passed, 0 failed, 0 skipped | 0 |
| Invoice integration evidence: duplicate issue, cross-tenant denial, stored PDF/hash, audit row, direct issued-total edit rejected | Passed | 0 |
| Prisma validation | Valid | 0 |
| Backend TypeScript check | Passed | 0 |
| Backend production build | Passed | 0 |
| Frontend lint | Passed | 0 |
| Migration safety audit | 3 passed, 0 failed | 0 |
| Test isolation policy | 5 passed, 0 failed | 0 |
| Release-gate policy | 6 passed, 0 failed | 0 |
| Billing release-config preflight tests | 6 passed, 0 failed | 0 |
| Latest frontend production build | Blocked by native memory allocation failure in Vite/Rolldown after transforming 4,049 modules | 1 |

One earlier frontend build completed with `RAYON_NUM_THREADS=1`, before the final Buyer Billing table adjustment. The final build was attempted after those edits but the native allocator failed, so the latest frontend bundle is **not verified**. No arbitrary timeout or test skip was used.

## Remaining decisions and release blockers

Required from Finance/tax owner:

1. Approval of all six plan prices and their effective dates; the current figures are drafts.
2. Supplier legal identity, address and GSTIN; authoritative invoice issuer; invoice numbering series and retention requirements.
3. Tax applicability, classification, rate source, customer place-of-supply and exemption rules, and how CGST/SGST versus IGST is selected.
4. Customer billing/GSTIN validation policy and compliant invoice/adjustment/credit-note rules.
5. Confirmation whether BID MI or Razorpay issues the authoritative document, preventing duplicate invoices.
6. Refund and credit-note reconciliation policy and provider-event support.

Required from infrastructure/Platform Admin:

1. Configure a private durable invoice storage path outside public web roots and provide backup, restore, access-control, and retention evidence.
2. Configure and test the approved invoice number allocator and the approved tax/jurisdiction policy adapter.
3. Wire invoice issuance to verified payment processing only after policy approval, with safe retry monitoring and reconciliation visibility.
4. Authorize external Razorpay Test Mode verification; verify the six candidate Plan IDs belong to the intended Test Mode merchant and match approved amounts/intervals. No provider IDs were checked during this task.
5. Verify deployment revision, database migration state, and release evidence on the authorized server. Server state remains unknown.

Until those inputs are approved and verified, invoice issuance and checkout remain disabled. Razorpay Live Mode remains disabled.
