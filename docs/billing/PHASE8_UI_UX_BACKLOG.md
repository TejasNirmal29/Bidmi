# Phase 8 Route-by-Route UI/UX Audit and Backlog

## Scope and evidence limit

This inventory covers the route declarations in `frontend/src/navigation/routes`. Source review confirms declared route roles and feature keys. Authenticated synthetic billing E2E passed for Buyer overview, plan selection/blocked checkout, history, Buyer permission denial, tenant isolation, legacy isolation, and Platform overview/permission denial. It does not prove visual quality at every viewport, keyboard behavior, assistive-technology conformance, or Vendor API authorization. No screen was deleted.

## Public and authentication routes

| Route(s) | Review |
|---|---|
| `/`, `/plans` | Public landing/pricing. Pricing is API-driven and avoids fabricated price/limits; Basic may be unavailable if config is absent. Verify the website’s “activate”/signup promise against actual signup and approval-gated checkout. Mobile public plan selection has prior limited coverage only. |
| `/auth/buyer-login`, `/auth/buyer-login/:orgSlug`, `/auth/buyer-mfa` | Buyer auth/MFA; protected downstream routes. Authenticated E2E, keyboard/MFA errors and expired-session recovery not run. |
| `/auth/vendor-login`, `/auth/vendor-login/:orgSlug`, `/auth/vendor-mfa` | Vendor auth/MFA. Same browser/a11y verification outstanding. |
| `/auth/platform`, `/auth/platform-mfa` | Platform auth/MFA; verify sensitive billing operations stay role-gated server-side. |
| `/auth/forgot-password`, `/auth/forgot-password/:orgSlug`, `/auth/reset-password`, `/auth/logout` | Recovery/logout; synthetic email/MFA recovery and navigation checks outstanding. |

## Buyer routes

| Route(s) | Declared access / review |
|---|---|
| `/buyer/home` | Buyer role; dashboard loading, feature/usage accuracy and responsive table/card behavior need browser review. |
| `/buyer/create-bid`, `/buyer/all-bids`, `/buyer/bids/:id`, `/buyer/bids/:id/edit` | Buyer role + `rfq`; check form validation, drafts, file errors, empty states and direct URL/API permission parity. |
| `/buyer/vendors`, `/buyer/vendors/create`, `/buyer/vendors/:id`, `/buyer/vendors/:id/edit` | Buyer role + `vendorPortal`; review dense tables/forms, vendor ownership, limits and responsive actions. |
| `/buyer/team`, `/buyer/team/create`, `/buyer/team/:id`, `/buyer/team/:id/edit` | Buyer role; verify admin permissions and limit-block messaging. |
| `/buyer/budgets`, `/buyer/budgets/create`, `/buyer/budgets/:id`, `/buyer/budgets/:id/edit` | Buyer role + `budget`; review approval/form errors and empty/loading states. |
| `/buyer/purchase-orders`, `/buyer/purchase-orders/:id`, `/buyer/purchase-orders/old/new` | Buyer role + `purchaseOrders`; legacy route name needs usage/redirect review; preserve until route telemetry confirms safe retirement. |
| `/buyer/reports` | Buyer role + `advancedAnalytics`; chart/table responsive and accessible descriptions to verify. |
| `/buyer/help` | Buyer role; confirm content/navigation and support link destinations. |
| `/buyer/settings` | Buyer role; review sensitive profile/account controls, validation and save/error feedback. |
| `/buyer/audit-logs` | Buyer role + `auditLogs`; verify tenant scoping, filters, readable table on narrow screens. |
| `/buyer/iravya-procurement`, `/buyer/iravya-procurement/create`, `/buyer/iravya-procurement/requests/:id` | Buyer role; legacy Procurement entitlement remains API authority. Review request forms, attachment/status/empty errors and no implied separate checkout. |
| `/buyer/billing` | Buyer role; sole customer billing portal. Authenticated E2E passed overview, plan selection, no-approved-price/pending checkout block, synthetic history, and staff permission-denial cases. Responsive/a11y coverage remains open. |

## Vendor routes

| Route(s) | Declared access / review |
|---|---|
| `/vendor/home` | Vendor role; verify vendor-scoped dashboard and loading/empty states. |
| `/vendor/all-bids`, `/vendor/bids/:id` | Vendor role + `rfq`; verify invited-vendor scope, bid form validation, attachment failure recovery. |
| `/vendor/negotiations` | Vendor role + `negotiations`; verify status/action messaging and narrow-screen controls. |
| `/vendor/awarded` | Vendor role + `rfq`; verify organization/vendor object scoping and empty state. |
| `/vendor/purchase-orders`, `/vendor/purchase-orders/:id` | Vendor role + `purchaseOrders`; verify read scope, document view/download and responsive tables. |
| `/vendor/iravya-procurement/sourcing` | Vendor role + `vendorPortal`; verify sourcing offer permissions and no Buyer billing leakage. |
| `/vendor/profile`, `/vendor/settings` | Vendor role; duplicate-ish profile/settings surface; compare navigation and actions before any consolidation. |
| `/vendor/reports` | Vendor role + `advancedAnalytics`; verify feature gate and accessible chart alternatives. |
| `/vendor/help` | Vendor role; verify links and support fallback. |

## Platform Admin routes

All declared Platform routes require `PLATFORM_SUPER_ADMIN` at the frontend route layer; server-side role/permission checks remain the security boundary.

| Route(s) | Review |
|---|---|
| Platform home/dashboard | Verify navigation consistency, aggregate loading/error states, responsive summaries and server scopes. |
| `/platform/billing` | Sole Platform billing area. Synthetic Platform administrator E2E passed overview and provider operations tab; a Buyer request to Platform billing was denied with 403. Operational tab error/empty states and a broader Platform role matrix remain open. |
| `/platform/plans` | Verify only canonical plan identities can be created; show missing approval/price states without defaults. |
| `/platform/organizations`, `/platform/organizations/new`, `/platform/organizations/:id` | Verify tenant targeting, plan assignment audit, legacy Procurement row wording, destructive action confirmation, form loading/errors. |
| `/platform/iravya-procurement`, `/platform/iravya-procurement/:id`, `/:id/sourcing`, `/:id/pricing` | Operational compatibility screens; no new billing lifecycle. Confirm labels do not imply an add-on checkout. |
| `/platform/procurement-catalogs`, `/:catalogId`, `/:catalogId/categories/new`, `/categories/:categoryId`, `/categories/:categoryId/items/new` | Review catalog CRUD validation, safe deletes, access previews, large lists and narrow layouts. |
| `/platform/vendors`, `/platform/vendors/new`, `/platform/vendors/:id`, `/:id/edit`, `/:id/coverage` | Review organization/vendor scope, forms, coverage maps/tables, loading/error states. |
| `/platform/admins` | Verify role-management protection, confirmation and audit feedback. |
| `/platform/audit` | Verify filters, pagination, tenant data minimization and table accessibility. |
| `/platform/settings` | Verify sensitive configuration validation and permission feedback. |

## Prioritized backlog

1. **P0 — partially complete:** Buyer administrator/staff, second-tenant Buyer, legacy Buyer and Platform synthetic browser states; billing permission denials and cross-tenant billing operation denial passed. Add Vendor authenticated role and object-scope E2E.
2. **P0 — billing coverage complete for this phase:** Buyer billing overview/history/plan selection/blocked checkout; Platform billing overview/Buyer denial; legacy Procurement GET stability/Core isolation passed. Expand Platform operation denial cases and include the billing suite in CI.
3. **P1:** Keyboard-only, focus order, screen-reader labels/live errors, contrast, zoom/reflow at 320/390px, desktop tables/forms across every route family.
4. **P1:** Exercise initial loading, empty, API failure, retry, stale session and upload failure states on high-impact Buyer/Vendor Procurement and billing forms.
5. **P2:** Compare `/vendor/profile` and `/vendor/settings`, legacy Buyer PO route, nav declarations and unused components with runtime/navigation evidence; only then propose consolidation.
6. **P2:** Reconcile public website signup/pricing copy with actual account onboarding and commercial approvals.

No duplicate screen was deleted: route usage, bookmarks and customer behavior have not been established by this source audit.
