# UI/UX Redesign Audit

## Scope and method

This is a route/code inventory of the billing and plan journey, not a visual audit of every application screen. Existing React, Ant Design, Redux Toolkit, layouts, and routes are retained. No dependency upgrade or broad visual rewrite was performed. Phase 6 adds a focused public pricing/catalog view and preserves the Buyer and Platform billing screens.

## Screen inventory

| Area | Existing screen/route | Decision | Notes |
|---|---|---|---|
| Public landing | `/` | Keep | Existing marketing entry; no unrelated landing redesign. |
| Public pricing | `/plans` | Add/improve | Backend catalog only; handles absent plan/price, blocked checkout, configured contact sales, mobile viewport. |
| Buyer login/MFA | `/auth/buyer-login`, MFA | Improve | Sanitized return target and selected plan survive auth; external redirects rejected. |
| Buyer home/dashboard | Existing Buyer home routes | Keep | Existing modules and behavior; no navigation pruning. |
| Buyer RFQ/bids/auctions | Existing bids routes and screens | Keep | Existing bid/business logic untouched. |
| Buyer vendors/team/budgets/PO/reports/settings/audit | Existing Buyer routes | Keep | Existing functionality and plan checks retained. |
| Buyer Procurement | Existing Iravya Procurement routes | Keep | Existing flows retained; legacy subscription gates unchanged. |
| Buyer billing | `/buyer/billing` | Keep/improve | One Core plan portal; approved prices/terms only, review/preview, pending and status states. |
| Platform plans/organizations | Existing Platform routes | Keep | Existing internal management, role gate and audits; do not remove controls without broader usage audit. |
| Platform billing | `/platform/billing` | Keep/improve | One Core operations and readiness area. |
| Platform Procurement/catalog/vendor tools | Existing Platform routes | Keep | Operational admin functions, not billing portals. |
| Vendor portal | Existing Vendor routes | Keep | Existing vendor-scoped authorization. |
| Iravya Vendor portal | Existing sourcing routes | Keep | Existing vendor-scoped authorization and workflow. |

## Usability/accessibility checks available

The public pricing browser spec uses a 390px viewport and verifies catalog display, selected plan return, unavailable-plan state, and no invented price. Login return sanitizer unit tests reject external and unapproved paths/query fields. These are targeted checks, not a complete WCAG audit or authenticated role-separated browser suite. The existing component framework is retained; no new UI dependency was added for this work.

## Remove/merge decision

No dead route or functional module was removed in this focused billing stage. Separate Procurement paid checkout/portal concepts are explicitly excluded from the roadmap. Historical schema and legacy Procurement administration remain for compatibility; their records and access checks must not be removed until the approved transition is rehearsed.
