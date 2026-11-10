# Phase 19 UI Control Coverage — 2026-10-28

## Executed control families

| Route / control | Role | Test | Result | API/database effect |
|---|---|---|---|---|
| `/auth/buyer-login/:tenant` submit and validation | Buyer / staff | `vendor-portal.spec.js` and `phase14-authenticated-local.spec.js` | 5 viewports and authenticated login paths pass | Local auth/session only |
| `/auth/vendor-login/:tenant` submit and validation | Vendor | Same | 5 viewports and authenticated login path pass | Local auth/session only |
| Iravya Vendor login and sourcing redirect | Vendor | Same | 5 viewports pass; authenticated sourcing check passes | No separate billing path |
| `/auth/platform` and MFA challenge | Platform Admin | `phase14-authenticated-local.spec.js` | Password + TOTP and protected billing path pass; second admin draft-price scenario passes | Synthetic auth and draft state in local DB |
| `/plans` plan display and disabled checkout | Public | `phase9-pricing-responsive.spec.js`, `public-plan-selection.spec.js` | 5 viewport responsive/structure checks and 2 public plan checks pass | Mocked catalog; checkout remains blocked |
| Buyer billing/plan history/authorization | Buyer, Vendor, staff | `phase14-authenticated-local.spec.js` | Role denial and Buyer plan/history cases pass | No provider calls |
| RFQ, attachment, invitation, quote, negotiation, approval, PO, cancel | Buyer/Vendor/staff/approver | `procurement-workflow.spec.js` | 3 independent successful fixture runs | RFQs, quotes, PO, audit, notifications persisted in disposable DB |
| Protected route redirects | Buyer/Vendor/Platform | `vendor-portal.spec.js` | 3 route groups pass | No write effect |
| Org/user management, settings/profile, all tables and dialogs | Applicable admins | No exhaustive per-control browser run | UNVERIFIED / PARTIAL | Not established |

The run covered 35 declared Playwright cases when counting the procurement spec once. Spec-isolated totals: **29 passed, 6 skipped, 0 failed**. The three procurement fixture repetitions are additional runs. A single-process full invocation had **26 passed, 6 skipped, 3 failed** from shared-IP authentication rate limiting.

This is a control-family map, not the exhaustive route/control inventory requested. Search, filter, sort, pagination, edit/delete, confirmation dialogs, downloads, settings saves, and error/empty/loading states still need route-by-route mapping and execution. The five billing-management tests were skipped because approved synthetic storage-state files were not supplied; one production-only Vendor test was skipped.
