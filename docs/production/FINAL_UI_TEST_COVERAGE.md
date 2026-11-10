# Final UI Test Coverage

## Automated browser evidence

Command: `npm.cmd run test:e2e -- phase14-authenticated-local.spec.js vendor-portal.spec.js public-plan-selection.spec.js phase9-pricing-responsive.spec.js --workers=1 --output=./test-results-phase16-verified-20261027`

Result: **25 passed, 0 failed, 1 skipped**. The skipped case is explicitly production-bundle-only. Tests used synthetic local accounts and isolated app/database fixtures.

Covered: Buyer login/billing/history/plan state and checkout-disabled state; Buyer Staff billing and Platform denial; Vendor and Iravya Vendor access boundaries; Platform Admin MFA and billing overview; unapproved draft pricing; tenant-scoped checkout operation lookup; session expiry/logout; Procurement configuration GET read-only behavior; pricing selector and public plan states; validation/login layouts at 375, 768, 1024, and 1440 pixels; protected-route redirects; no Razorpay network calls.

## Not covered / release gaps

- Every rendered control across all 79 routes was not inventoried or exercised.
- Full synthetic RFQ-to-audit-history business workflow was not run.
- Vendor quotation upload/document access, all PO actions, all modal/dropdown/table actions, and all Platform Admin CRUD flows are not exhaustively verified.
- Accessibility evidence is structural (landmarks/headings and responsive checks), not a complete WCAG/axe or assistive-technology audit.
- No broad mobile device/browser matrix beyond tested viewport widths.

These are coverage gaps, not claims that the corresponding features are defective. Production remains NO-GO until coverage and failures are resolved.
