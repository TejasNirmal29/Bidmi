# BID MI Feature Inventory — source discovery snapshot

Date: 2026-10-27. This is a route and module inventory with verification status, not a claim that every control or workflow has been exercised. Source counts: 54 frontend route-path declarations across Buyer, Vendor and Platform route folders; 293 backend HTTP verb registrations under `backend/src/modules`; 23 backend module directories.

## Portal inventory

| Portal / feature group | Source presence | Status from this session |
|---|---|---|
| Buyer authentication, MFA, dashboard, organization/team, vendors | Frontend route modules and backend auth/platform/vendor modules | Implemented; not exhaustively browser-verified |
| Buyer RFQ, bidding, quotation review, negotiations, approvals, budgets, POs, reports, notifications, settings | Buyer route files; `rfq`, `bid`, `quotation`, `negotiation`, `approvals`, `budget`, `purchase-order`, `reports`, `notification`, `options` modules | Implemented; unit/security subsets pass; complete lifecycle unverified |
| Buyer billing and plan selection | Public catalog and authenticated billing routes; buyer billing page | Implemented with policy gates; external checkout not verified; policy remains pending |
| Vendor login/MFA, dashboard, invitations, quotations, negotiations, documents, notifications/settings | Vendor route files and `vendor`, `vendor-documents`, `quotation`, `negotiation`, `notification`, `upload` modules | Implemented; full vendor action/document matrix unverified |
| Iravya Vendor sourcing | Vendor sourcing frontend and `iravya-procurement` endpoints | Implemented in source; complete quote/document/status path unverified |
| Platform Admin organizations, plans, pricing, billing, vendors, procurement catalogs, settings, audit | Platform route modules and `platform`, `billing`, `iravya-procurement`, `audit` modules | Implemented; full admin CRUD and recovery paths unverified |
| Shared auth/session/MFA, uploads, exports, PDFs, realtime, scheduled work | `auth`, `upload`, export/PDF utilities, `realtime`, `jobs` | Implemented in source; exhaustive end-to-end permissions and failure behavior unverified |

## API module map

The registry is in `backend/src/modules/main.mts`. It mounts auth, bid, upload, platform, org-plan and billing at `/api/v1`; domain routers additionally include approvals, audit, bid-ranking, budget, Iravya Procurement, negotiation, notifications, options, price revisions, purchase orders, quotations, reports, RFQ, vendor and vendor documents. The 293 count is registration statements, not unique API URLs; route parameters and middleware alter the effective surface.

## Classification

- **Implemented and locally unit-verified:** portions with passing backend regression tests, including tenant predicates, billing policy gates, webhook signatures/deduplication, procurement DTO/authorization helpers, and migration safety policy.
- **Implemented but not fully verified:** portal pages and workflows listed above; no route-by-route control run occurred.
- **Partially implemented / blocked:** Razorpay API contract lacks a required subscription `total_count`; initial customer mapping and customer deduplication have no complete checkout workflow; see Razorpay reports.
- **Missing verification:** complete RFQ-to-PO lifecycle, role matrix across every control, document download/upload confidentiality, accessibility scan, 375/768/1024/1440/1920 viewport matrix, and production infrastructure evidence.
- **Intentionally disabled/gated:** external provider calls in the local test environment, checkout without approval, unapproved commercial prices/entitlements, and live Razorpay mode.

## Traceability

The source route declarations are in `frontend/src/navigation/routes/**`. Backend registrations are in `backend/src/modules/**/routes.mts`, `router.mts`, and `backend/src/modules/billing/api/routes.mts`. Executed evidence and uncovered areas are tracked in `COMPLETE_UI_TEST_MATRIX.md` and `PROCUREMENT_E2E_RESULTS.md`.
