# Phase 18 Procurement E2E — 2026-10-28

## Result

The new isolated synthetic browser scenario completed the supported Buyer RFQ-to-issued-PO workflow in a prior clean run: **1 passed** (19.7 seconds). It uses authenticated browser login for Buyer, staff, invited Vendor, non-invited Vendor, foreign-tenant Buyer, and a distinct approver; authorized API calls then exercise the workflow and verify returned side effects.

Coverage includes invalid RFQ and quote rejection, required package-document upload before publish, invitation visibility, private RFQ denial to a non-invited vendor, foreign-tenant 404, negotiation and vendor message, evaluation/award, Enterprise entitlement, GST/bill-to requirements, approval pending, staff denial, creator self-approval denial, reject/resubmit, separate approver approval, PO issuance, vendor PO visibility, notification, audit history, and cancellation of a separately opened RFQ. Synthetic fixture records are in the ignored local test fixture/database only.

The test is [`frontend/e2e/procurement-workflow.spec.js`](../../frontend/e2e/procurement-workflow.spec.js). It uncovered and fixed the RFQ attachment upload URL merge and audit-router middleware scoping defects.

## Current rerun and combined-suite evidence

The latest standalone rerun did not enter the workflow: Chromium returned `net::ERR_NETWORK_ACCESS_DENIED` navigating to `127.0.0.1:5174`. Direct HTTP checks from the same environment were also denied. Earlier combined Playwright execution ran into authentication rate limiting at the foreign Buyer login after preceding auth-heavy tests; the focused run on a fresh window passed. We have not weakened rate limits. Therefore, the prior focused pass is valid evidence, but procurement is not currently reproducible in this execution boundary.

The non-procurement browser batch completed 34 tests (**28 passed, 6 skipped, 0 failed**). See the test-results report for skips and whole-suite limits.
