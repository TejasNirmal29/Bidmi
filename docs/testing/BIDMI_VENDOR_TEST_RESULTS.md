# Vendor Portal Test Results

## Verified

- Standard Vendor and Iravya Vendor login screens rendered and validated required email/password fields in Chrome at 1440×900, 1366×768, 768×1024, and 390×844.
- No horizontal page overflow, browser page errors, console errors, failed requests, or HTTP error responses were observed during the login checks.
- All 12 vendor routes declared in the route configuration were visited without auth state and redirected to Vendor Login.
- Tenant-scoped vendor login pages render without an additional organization-slug input. The production generic login organization-context check passed.
- The Iravya sourcing API returned 401 without authentication.

## Route inventory discovered

`/vendor/home`, `/vendor/all-bids`, `/vendor/bids/:id`, `/vendor/negotiations`, `/vendor/awarded`, `/vendor/purchase-orders`, `/vendor/purchase-orders/:id`, `/vendor/iravya-procurement/sourcing`, `/vendor/profile`, `/vendor/settings`, `/vendor/reports`, `/vendor/help`.

## Blocked / not run

No authenticated vendor session was entered. Invitation visibility, vendor profile, company documents, RFQ eligibility, quote drafts/submission, upload validation, PO fulfilment, vendor-specific access boundaries, persistence, and messages remain unverified. No vendor test records or uploads were created.

### Phase 2 status — 2026-10-25

Separate visible Vendor and Iravya Vendor Chrome contexts were opened for fresh manual sign-in. After the retry status check, both still reported their login routes. No authenticated screens were verified and no previously exposed password was reused.

## Evidence

Public login screenshots are under [`screenshots/`](screenshots/). Final production-mode browser suite: 16 passed across the complete suite; vendor-specific checks passed.
