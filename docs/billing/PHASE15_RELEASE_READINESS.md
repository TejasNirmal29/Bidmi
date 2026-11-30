# Phase 15.1 release readiness

## Local result: PARTIALLY READY

All final code checks and synthetic authenticated browser tests pass. The EACCES test blocker was resolved by running the repository's existing disposable PostgreSQL harness through the approved local execution boundary. Local pricing review and Buyer/Platform Admin flows are verified, but the standard local startup helper still stops at its environment-file guard and an unrelated Phase 14-tagged process occupies port 5000. The E2E run used a safe isolated Vite env directory and backend port 51801 instead.

**No commercial activation or production deployment is approved by these results.**

## Local test endpoints and database

- Frontend during Playwright: `http://127.0.0.1:5174/`.
- Backend during Playwright: `http://127.0.0.1:51801/api/v1/health`.
- Disposable database: `bidmi_phase14_local` / `bidmi_phase14` at `127.0.0.1:55435`.
- PostgreSQL system identifier: `7701228541951836008`.
- Instance marker: `phase14-9234dbdffcb944f991396151bb5df8ca`.
- Persistent Phase 14 database: 80 migrations, up to date; its migration status check was read-only. The full backend suite applied migrations only to its separate fresh temporary PostgreSQL cluster.

The Playwright-owned Vite server and this phase's backend process were stopped after testing. The isolated PostgreSQL cluster was already running and was left running. The prior process on port 5000 has no matching `.phase14-local/local-services.json`; it was not reused or stopped.

## Verified implementation

- Fixed proposal catalog contains the six requested INR monthly/yearly amounts, all GST excluded and unapproved. Enterprise uses “Starting at” and sales contact behavior.
- Platform Admin can view proposals, save a draft, create a revised version, and submit it for approval. Submission records an audit request only; it never approves, links a provider plan, or enables checkout.
- Public production catalog does not expose draft amounts. Customer checkout remains blocked until approved current pricing and policy/provider gates are satisfied.
- BASIC remains absent from `plans`. Admin review reports `PLAN MISSING`; the public plan card shows a non-chargeable incomplete placeholder with no invented limits/features; checkout is disabled. No Basic Plan or PlanPrice row was created.
- Final E2E read-only verification found the submitted synthetic Business drafts remain unapproved, provider-unlinked, and without effective dates.
- Existing Buyer billing and Platform Admin billing areas remain the only billing portals. Procurement remains bundled under the same Core plan architecture; no separate Procurement checkout was introduced.

## Commercial and operational gates

- Product/Finance must approve complete feature and quota definitions, support commitments, trial rules, billing intervals, prices, GST/tax treatment, invoice ownership, and Enterprise starting/quote behavior.
- BASIC requires a complete approved plan definition before any PlanPrice can be persisted or any entitlement can be activated. The repository/website mismatch report is `PHASE15_COMMERCIAL_DISCREPANCY_REPORT.md`.
- Razorpay provider-plan mapping and test-mode execution remain separately gated. No provider request was made.
- No customer mapping or legacy Procurement subscription conversion was performed.

## Safety

- No migrations, shared database writes, or production data changes.
- Only synthetic Buyer/Vendor/Platform accounts and non-chargeable draft rows were written to the identity-verified disposable Phase 14 database.
- No organization plan assignment, entitlement, Procurement lifecycle, or legacy subscription changed.
- No Razorpay calls, charges, production secrets, or outbound mail.
- Existing frontend env guard was preserved. The test-only Vite harness used a temporary empty env directory.

See `PHASE15_TEST_REPORT.md` for detailed counts and the EACCES diagnosis.
