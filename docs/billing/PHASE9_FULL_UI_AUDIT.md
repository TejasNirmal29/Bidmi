# Phase 9 Full UI Audit

## Scope and evidence

Route declarations were inspected across Public, Auth, Buyer, Vendor (including Iravya Vendor), and Platform Admin. There are 79 declared paths in the route inventory. Protected-route browser checks cover all discovered Buyer and Vendor routes and all 25 Platform routes; these are anonymous redirect checks, not authenticated visual inspection. Pricing and login screens were rendered at representative widths. The running localhost tab initially showed a blank Vendor settings page and no known dev server was available, so no claim is made that all authenticated screens were visually audited.

## Route inventory and keep/improve decisions

| Area | Routes | Decision and observations |
|---|---|---|
| Public | `/`, `/plans` | Keep. `/plans` is API-driven, shows configured price/features/limits only, and represents missing approved catalog data as unavailable. Add accessible page heading and explicit planned Procurement tier labels. Signup/trial promises on the public site still need commercial/onboarding reconciliation. |
| Authentication | `/auth/buyer-login`, `/auth/buyer-login/:orgSlug`, `/auth/vendor-login`, `/auth/vendor-login/:orgSlug`, `/auth/platform`, `/auth/platform-mfa`, `/auth/forgot-password`, `/auth/forgot-password/:orgSlug`, `/auth/reset-password`, `/auth/buyer-mfa`, `/auth/vendor-mfa`, `/auth/logout` | Keep all. Responsive form validation was checked at desktop/laptop/tablet/mobile for Buyer, Vendor and Iravya Vendor login. MFA, recovery, keyboard-only, timeout and authenticated return-flow testing remain open. |
| Buyer | `/buyer/home`; `/buyer/create-bid`; `/buyer/all-bids`; `/buyer/bids/:id`; `/buyer/bids/:id/edit`; `/buyer/vendors`; `/buyer/vendors/create`; `/buyer/vendors/:id`; `/buyer/vendors/:id/edit`; `/buyer/team`; `/buyer/team/create`; `/buyer/team/:id`; `/buyer/team/:id/edit`; `/buyer/budgets`; `/buyer/budgets/create`; `/buyer/budgets/:id`; `/buyer/budgets/:id/edit`; `/buyer/purchase-orders`; `/buyer/purchase-orders/:id`; `/buyer/purchase-orders/old/new`; `/buyer/reports`; `/buyer/help`; `/buyer/settings`; `/buyer/audit-logs`; `/buyer/iravya-procurement`; `/buyer/iravya-procurement/create`; `/buyer/iravya-procurement/requests/:id`; `/buyer/billing` | Keep all. Existing route auth and feature declarations were reviewed. Billing remains the single Buyer billing portal. Procurement tier labels are informational and current legacy subscription summary remains distinct. Improve responsive dense forms/tables, API empty/error/retry states, and keyboard/assistive labels; the entire authenticated Buyer portal was not visually exercised in this phase. Keep the legacy PO route until telemetry and redirect behavior are reviewed. |
| Vendor | `/vendor/home`; `/vendor/all-bids`; `/vendor/bids/:id`; `/vendor/negotiations`; `/vendor/awarded`; `/vendor/purchase-orders`; `/vendor/purchase-orders/:id`; `/vendor/iravya-procurement/sourcing`; `/vendor/profile`; `/vendor/settings`; `/vendor/reports`; `/vendor/help` | Keep all. Login responsiveness and protected-route redirects were checked. Verify authenticated object scope, responsive tables, upload/error states and screen-reader behavior. Keep profile/settings separate until usage and responsibility overlap are understood. No Buyer billing controls are intentionally exposed. |
| Platform Admin | `/platform/home`; `/platform/dashboard`; `/platform/billing`; `/platform/plans`; `/platform/companies`; `/platform/companies/new`; `/platform/companies/:id`; `/platform/iravya-procurement`; `/platform/iravya-procurement/:id`; `/platform/iravya-procurement/:id/sourcing`; `/platform/iravya-procurement/:id/pricing`; `/platform/procurement-catalogs`; `/platform/procurement-catalogs/new`; `/platform/procurement-catalogs/:catalogId`; `/platform/procurement-catalogs/:catalogId/categories/new`; `/platform/procurement-catalogs/categories/:categoryId`; `/platform/procurement-catalogs/categories/:categoryId/items/new`; `/platform/vendors`; `/platform/vendors/new`; `/platform/vendors/:id`; `/platform/vendors/:id/edit`; `/platform/vendors/:id/coverage`; `/platform/admins`; `/platform/audit-trail`; `/platform/settings` | Keep all. All 25 declared protected paths were included in route redirect test inventory. Platform billing remains the single administration area. Authenticated screens, role permutations, destructive confirmations, narrow-screen tables and audit actions still need visual/browser review. Existing Procurement screens are operational compatibility surfaces, not separate billing. |

## Confirmed changes

- Pricing page heading uses an h1 at desktop and mobile sizes.
- Fixed plan-to-Procurement tier labels appear as “planned” and explain that the mapping does not activate access.
- Buyer billing shows the planned mapping separately from the currently returned legacy Procurement subscription summary; it does not mutate access.
- Protected-route test inventory now covers all 25 Platform routes and accepts the safe `returnTo` parameter on Buyer login redirects.
- No working route or feature was removed.

## Prioritized backlog

1. P0: obtain approval for fixed plan features/quotas, tier capability rules, commercial terms and legacy precedence; do not activate mapping as authorization.
2. P0: run authenticated synthetic Buyer, Vendor, Iravya Vendor and Platform browser journeys against a verified disposable backend; include tenant isolation and billing permissions.
3. P1: review 320px–desktop reflow, keyboard focus, accessible labels/live errors, contrast and screen-reader output for each major form/table family.
4. P1: exercise loading, empty, failure, retry, stale session and upload failure states in authenticated high-impact flows.
5. P2: compare `/vendor/profile` and `/vendor/settings`, and assess `/buyer/purchase-orders/old/new` with navigation/telemetry evidence before considering consolidation.
6. P2: reconcile public website Activate/Free Trial copy with approved policy and implemented onboarding.
