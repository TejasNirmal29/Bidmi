# Phase 19 Procurement Repeatability — 2026-10-28

## Fixtures

Extended `backend/test/phase14-create-synthetic-fixtures.mjs` to create three independent Phase 19 Buyer/Vendor tenants, each with a separate foreign-tenant Buyer, invited and non-invited vendors, Buyer staff, and procurement approver. The setup validates the exact marked disposable PostgreSQL identity before writing, uses transaction-scoped inserts, checks for namespace collisions, preserves the fixture manifest atomically, and uses active Enterprise only. Credentials remain in ignored local fixture state. The unique-vendor GST constraint was observed during setup; the second synthetic vendor receives a distinct test GST value.

The Playwright scenario selects its tenant using `PHASE19_FIXTURE_INDEX=0|1|2`. No real customer or provider data is used.

Fixture records are retained as repeatability evidence in the marked disposable database. The scenario performs no broad cleanup; any later cleanup must target only the recorded Phase 19 organization IDs after revalidating the database marker.

## Results

Each independent tenant completed one full successful Buyer-to-Vendor RFQ workflow on a retry/clean run: **3 successful independent fixtures**. One earlier attempt on fixture 0 timed out during browser teardown after the API had logged the cancellation and side effects; rerunning that fixture passed. This timeout remains reported as a failed attempt, not counted as a pass. Separate prior reruns on the older Phase 18 fixture also passed but do not count toward the three independent fixtures.

Coverage includes RFQ validation and publication, required Buyer/Vendor documents, invitation, quote, non-invited Vendor denial, foreign-tenant RFQ 404, negotiation/message, evaluation/award, approval separation, PO issue and Vendor visibility, RFQ audit, notification, and cancellation. The E2E asserts that the issued PO appears in the Vendor notification response. It also rejects staff PO creation, self-approval, invalid RFQ/quote state, and missing package documents.

## Persisted side effects

Read-only checks against `bidmi_phase14_local` confirmed these results per independent tenant:

| Fixture tenant | RFQ E2E records | Linked POs | Issued POs | RFQ audit rows | Vendor notification rows |
|---|---:|---:|---:|---:|---:|
| `phase19-procurement-…-r1` | 2 | 2 | 2 | 32 | 16 |
| `phase19-procurement-…-r2` | 1 | 1 | 1 | 16 | 8 |
| `phase19-procurement-…-r3` | 1 | 1 | 1 | 16 | 8 |

Fixture 1 has two completed workflows because the timed-out teardown attempt completed its business/API actions before the successful retry. Notification rows are tenant-level totals and can include notifications from other test actions; each successful browser run also checked its specific PO ID in the Vendor notification response.

## Gaps

No duplicate quote submission contract is asserted because the supported duplicate/version behavior is not established by the current workflow. The scenario checks foreign-tenant RFQ access, but it does not directly attempt cross-tenant retrieval of an uploaded document by document ID. Those cases remain open; unsupported business behavior was not invented.
