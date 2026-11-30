# Phase 7 UI/UX Screen Inventory and Audit

## Scope

Repository route and copy inventory for SaaS plan/billing and Procurement surfaces. This is not a visual verification of every screen at all breakpoints or a complete accessibility conformance audit. No unrelated business workflow or route was removed.

| Screen | Route/area | Decision and current work |
|---|---|---|
| Public landing | `/` | Keep. Existing entry route; external CMS remains separately owned. |
| Public pricing | `/plans` | Keep Phase 6 catalog; backend values only, no fabricated price/limits. Basic can display unavailable if catalog is not configured. |
| Buyer login/MFA | Existing auth | Keep secure same-app return selection; no registration journey exists in repository. |
| Buyer dashboard/plan usage | Buyer home | Keep; label Procurement as access rather than a separately paid add-on; no new quota claims. |
| Buyer Core billing | `/buyer/billing` | Keep as the sole customer billing portal. |
| Buyer Procurement list/create/detail | Existing Iravya routes | Keep functionality, scoped authorization and legacy access. Replace separate-add-on copy with BID MI administrator/plan-entitlement wording. |
| Buyer RFQ/bids/vendors/PO/team/budget/reports/settings/audit | Existing Buyer routes | Keep existing workflows, plan gates and permissions; no full-screen redesign in Phase 7. |
| Platform Core billing | `/platform/billing` | Keep as the sole billing administration area. |
| Platform plans | Existing Platform plan route | New plan creation accepts only canonical identity values. Metadata remains Platform-only. |
| Platform organization detail | Existing organization route | Retain legacy Procurement configuration for compatibility, but label it as legacy access, not purchased add-on. This is not a new billing screen. |
| Platform Procurement requests/catalog/vendors | Existing Platform routes | Keep operational workflows; no billing lifecycle. |
| Vendor portal | Existing Vendor routes | Keep vendor-scoped authentication, navigation and business workflows; no billing actions. |
| Iravya Vendor sourcing | Existing sourcing routes | Keep vendor-scoped sourcing workflows; no Buyer/Platform billing access. |

## Improvements and remaining UX work

Changed misleading “separately subscribed/add-on” Buyer text and Platform organization labels. Do not display a Core-derived Procurement tier as active until the server bridge, enum, approved quotas/catalog/visibility rules and compatibility policy are ready. Current Buyer UI still reports existing legacy access data.

Screen-by-screen responsive, keyboard, contrast and assistive-technology testing is outstanding beyond the targeted public pricing E2E at a mobile viewport. Add authenticated synthetic Buyer/Platform states and vendor-role route checks before release. Navigation removal requires route-usage confirmation and is not part of this phase.
