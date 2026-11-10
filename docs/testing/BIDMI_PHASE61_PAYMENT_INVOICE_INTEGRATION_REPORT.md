# BID MI Phase 61 — Payment-to-Invoice Integration Report

Date: 2026-11-03  
Scope: local code and disposable PostgreSQL only. No production/shared database, external Razorpay API, deployment, or live mode access was used.

## Verdicts

| Area | Verdict | Evidence |
|---|---|---|
| Payment-to-invoice technical path | **PASS, behind disabled gate** | Persisted successful checkout/webhook payments enqueue one tenant-bound job; synthetic invoice was issued and its authorized download/history verified. |
| Invoice numbering and tax policy | **BLOCKED** | Concurrency-safe technical adapters exist, but Finance/tax approvals, issuer, numbering series, and effective organization jurisdiction rows are not approved/configured. |
| Refund and credit notes | **BLOCKED** | Payment status can record `REFUNDED`; there is no approved refund adjustment/credit-note issuer, numbering, or tax policy. No authoritative credit note is created. |
| Six plan candidates | **LOCAL VALIDATION PASS; provider mappings UNVERIFIED** | Six IDs and gross amounts remain unique candidates. They are not promoted to approved mappings; no provider verification was performed. |
| Razorpay Test Mode | **NO-GO** | No external API calls or dashboard verification; commercial and tax approvals/provider account evidence remain outstanding. Checkout remains gated by existing controls. |
| Production | **NO-GO** | Server/deployed revision, approved invoice/tax policy, durable production storage, backup/restore and operational monitoring are not verified. |

## Integration changes

- Added migration `20261103140000_billing_invoice_reconciliation`: one BID MI reconciliation job per payment, tenant/payment composite foreign key, leases, retry/policy-blocked states, an approved invoice-number series, and approved organization tax-jurisdiction policies. Prisma validation requires and now includes the composite uniqueness constraint.
- Checkout verification queues reconciliation in the same transaction that persists the verified payment, only when the invoice integration gate is enabled and the merged payment status is successful. Webhook handling applies the same rule after signature verification, internal subscription lookup, and provider-plan match.
- Both paths persist the provider plan ID in the payment snapshot. Invoice lookup and draft creation recheck the tenant, BID MI subscription, approved price, amount, currency, and persisted provider plan ID. Foreign application/provider plans fail closed.
- Added a leased worker with exponential retry for temporary issuance/storage failures and a `POLICY_BLOCKED` state for missing approvals. The worker does not change payment verification or entitlement outcomes. Platform billing admins can inspect job status and requeue a policy-blocked job with an audited reason.
- Reused `BillingInvoiceIssuanceService`, the existing immutable invoice snapshot, PDF renderer and private filesystem document store. Added PostgreSQL-backed number allocation and jurisdiction resolution. Number allocation is an atomic series update; approved effective policy resolution requires exactly one active jurisdiction row.
- The application integration is explicitly disabled unless `BILLING_INVOICE_INTEGRATION_ENABLED=true` and every issuer, inclusive-tax, supplier, approval-reference and private-storage setting is present. The six provider amounts are gross candidates; the invoice split recovers the base and tax from the gross amount and does not add tax again.
- Provider subscription snapshots now require `plan_id`. The webhook event/payment merge preserves a previously persisted refund against later stale events; successful payment reconciliation remains idempotent.

## Focused evidence

- Checkout verification, invoice runtime, inclusive-GST math and issuance unit tests: **22/22 passed**, 0 failed, 0 skipped.
- Razorpay provider tests after adding the required `plan_id` fixtures: **7/7 passed**, 0 failed, 0 skipped.
- Fresh disposable PostgreSQL payment-to-invoice test: **1/1 passed**. It verified checkout persistence/replay, one queued job, pending-policy rejection, four concurrent unique invoice numbers, storage failure → retry → issuance, invoice history, tenant-isolated listing/download, PDF bytes/hash, issuance audit, immutable monetary snapshot, and no second invoice on replay.
- Fresh disposable PostgreSQL webhook integration: **1/1 passed**. It verified signed event persistence, outbox creation, duplicate event replay, and wrong-plan quarantine without creating a payment.
- Fresh durable webhook regression: **8/8 passed**, 0 failed, 0 skipped.
- Each database integration run used the repository harness, a fresh loopback-only PostgreSQL cluster and synthetic fixtures; the harness applied all **100 migrations**, including migration 100.
- Full guarded backend regression on a fresh disposable PostgreSQL cluster: **293 tests, 293 passed, 0 failed, 0 skipped, exit code 0**. All **100 checked-in migrations** applied successfully in the isolated harness.
- `npm run typecheck`: **PASS**. `npx prisma validate --schema prisma/schema.prisma`: **PASS**. `npx prisma generate`: **PASS**. `npm run build` (backend): **PASS**.
- Migration safety: **3/3 passed**. Isolation policy: **5/5 passed**. Release-gate policy: **6/6 passed**.
- Frontend lint: **PASS**. Frontend production build: **PASS**, 4,049 modules transformed, Vite 8.3.5; Node v24.20.0. The build passed with `RAYON_NUM_THREADS=1`. At diagnostic time the host exposed 16 logical CPUs, 15.7 GiB total memory and 2.5 GiB free. The prior native allocator failure was not reproduced in this bounded build attempt; the environment still has constrained free memory, so this does not certify a different build host.
- No Playwright/browser run was in Phase 61 scope; the changed browser-facing invoice history/download path was covered through its existing backend repository integration. Browser UI behavior remains unverified in this phase.

## Refunds, taxes and commercial controls

- Refund status is recognized as a payment state and monotonic replay handling prevents a later stale success/failure event from undoing `REFUNDED`. Partial refunds, refund-to-invoice adjustments, credit-note persistence/numbering, and tax reversal are **not implemented/authorized**. Do not treat an invoice as financially adjusted solely because payment status is refunded.
- Do not enable invoice issuance until authorized owners supply: (1) invoice issuer/legal identity and authoritative-document decision, (2) numbering series and effective dates, (3) supplier legal address/GSTIN, (4) Finance/tax policy approval and 18% applicability for each relevant customer, (5) tax classification and place-of-supply resolution, (6) IGST or CGST/SGST treatment decision, and (7) customer billing identity data.
- The integration’s config names are `BILLING_INVOICE_INTEGRATION_ENABLED`, `BILLING_INVOICE_TAX_APPROVED`, `BILLING_INVOICE_PRICING_MODE`, `BILLING_INVOICE_TAX_APPROVAL_REF`, `BILLING_INVOICE_TAX_RATE_BPS`, `BILLING_INVOICE_TAX_RATE_SOURCE`, `BILLING_INVOICE_TAX_COMPLIANCE_REF`, `BILLING_INVOICE_APPROVED`, `BILLING_INVOICE_APPROVAL_REF`, `BILLING_INVOICE_ISSUER_LEGAL_NAME`, `BILLING_INVOICE_NUMBERING_APPROVAL_REF`, `BILLING_INVOICE_COMPLIANCE_REF`, `BILLING_INVOICE_AUTHORITATIVE_DOCUMENT`, `BILLING_INVOICE_SUPPLIER_APPROVED`, `BILLING_INVOICE_SUPPLIER_LEGAL_NAME`, `BILLING_INVOICE_SUPPLIER_ADDRESS`, `BILLING_INVOICE_SUPPLIER_STATE_CODE`, `BILLING_INVOICE_SUPPLIER_GSTIN`, and `BILLING_INVOICE_STORAGE_DIR`. Presence is not approval; approved references and rows must be backed by owner evidence.

## Operational readiness still required

1. Finance/tax owners approve issuer, numbering series, tax applicability/classification, supplier identity, place-of-supply decision and refund/credit-note policy.
2. Infrastructure provisions private durable storage at `BILLING_INVOICE_STORAGE_DIR`, access controls, encrypted backups, restore rehearsal and retention policy. Current storage is private local filesystem storage; production object storage is not verified.
3. Operators provision approved `billing_invoice_number_series` and exactly one effective approved `billing_tax_jurisdiction_policies` row per eligible organization; audit their approval references.
4. Operations monitors worker health, retry age/count, `POLICY_BLOCKED` backlog, missing documents and hash/availability failures, with alerts and a replay/runbook.
5. Route a signed staging webhook only after authorized Test Mode setup; verify account/environment and all six provider IDs against approved plan amount/currency/interval before enabling any checkout gate.
6. Obtain authorized read-only server access and verify deployed revision, migrations, storage, backup/restore and monitoring. No server access or deployed state was verified here.

## Remaining boundaries

- The six supplied Razorpay IDs remain unverified candidates with proposed gross INR amounts. Commercial pricing and 18% GST applicability are not approved by this report; no IDs were created or changed.
- No payment was made and no external provider response, invoice compliance status, refund, deployment, backup, restore, or monitoring evidence is claimed.
- Provider ownership is checked against the approved plan ID using the application’s configured server credentials and provider environment. There is no verified external merchant-account identity evidence in this phase; confirm the Test Mode account and environment before any authorized provider test.
- Invoice issuance requires the separate explicit gate and approved runtime inputs. Missing tax/jurisdiction/numbering policy leaves jobs blocked or retriable; missing provider-plan evidence prevents invoice creation.
- Full browser regression and accessibility verification were not run in Phase 61.

## Regression fixes recorded

- First full run: 293 total, 290 passed, 3 failed, exit code 1. The failures were a disposable-test cleanup ordering issue and two HTTP provider fixtures missing the now-required `plan_id` field. Updated cleanup to delete the invoice before its payment and completed the provider snapshots in those test fixtures.
- Second full run: 293 total, 292 passed, 1 failed, exit code 1. The invoice worker correctly claimed other pending fixture jobs in the shared disposable database. The integration now orders its own synthetic job first and claims one job per assertion, preserving unrelated queue rows.
- Final full run: 293/293 passed, exit code 0. Focused reruns passed before the final run.

## Main files touched in Phase 61

- `backend/prisma/schema.prisma` and `backend/prisma/migrations/20261103140000_billing_invoice_reconciliation/migration.sql`
- `backend/src/modules/billing/repositories/billing-invoice-reconciliation.repository.mts` and `billing-invoice-policy.repository.mts`
- `backend/src/modules/billing/services/billing-invoice-reconciliation.worker.mts`, `billing-invoice-runtime.mts`, checkout verification, Razorpay webhook synchronization and provider snapshot parsing
- `backend/src/app.mts`, platform billing controller/routes/DTOs, and billing unit/integration tests
