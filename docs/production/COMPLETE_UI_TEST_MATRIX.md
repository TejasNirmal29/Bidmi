# UI Control Test Matrix — 2026-10-28

## Evidence boundary

### Phase 17 update

Runtime recovery allowed the suite to execute. The latest full run discovered 31 tests and finished **23 passed, 6 skipped, 2 failed**. The skips are five billing-management tests that need separately supplied authenticated state and one production-bundle-only generic-login test. The two failures were Platform Admin login/MFA flows; see [Phase 17 runtime diagnostics](PHASE17_RUNTIME_DIAGNOSTICS.md). A focused Buyer authenticated smoke passed 1/1; the Vendor route guard passed 1/1 after clearing persisted auth; Iravya Vendor responsive checks passed 4/4.

The portal rows below remain a control-family checklist, not a line-by-line inventory of every interactive control. Every meaningful control across all current pages has **not** yet been inventoried or executed. Full procurement workflow and accessibility automation remain outstanding.

The initial Phase 17 runner diagnosis confirmed that test discovery works and Chrome launches when loopback execution is allowed.

The prior Phase 16 evidence records 25 passed, 0 failed and 1 explicit production-bundle skip across an authenticated subset, four viewport widths and selected billing/access paths. It remains historical and is distinct from the Phase 17 counts above.

## Portal matrix

| Portal / control family | Source inventory | Prior executed evidence | Phase 17 executed status | Required next coverage |
|---|---|---|---|---|
| Public pricing: interval selector, plan cards, CTA/contact-sales | `views/Public/Pricing`, public routes | Historical draft-pricing and responsive subset | Both draft pricing and missing-BASIC states passed; fixed plan responsiveness passed | Remaining controls, errors, keyboard and additional widths |
| Buyer auth/MFA/session | Buyer auth routes/pages | Historical login, MFA, expiry/logout subset | Buyer admin/staff login and logout/session revocation passed; Vendor logins passed; Platform Admin MFA failed in latest full run | Invalid credentials, lockout/rate limit, stable admin fixture, recovery and keyboard |
| Buyer RFQ/bid/quotation/negotiation/approval/PO | Buyer route modules | No full lifecycle proof | No full lifecycle run | Every form/action and expected DB/audit/notification effects plus negative paths |
| Buyer budget/reports/notifications/settings | Buyer route modules | Not exhaustive | Not run | Search/filter/sort/pagination/export/read/write and permission matrix |
| Buyer billing | Buyer billing page/API | Historical billing display and disabled checkout subset | Authenticated Buyer billing smoke passed; checkout was blocked and no provider request occurred; five state-driven billing tests skipped | Approved test flow, errors/retry/duplicate handling and entitlement checks |
| Vendor and Iravya Vendor | Vendor route modules | Historical auth/protected-route subset | Authenticated Vendor and Iravya Vendor flows passed; login layouts passed at all four viewports; unauthenticated route guards passed | Invite, bid submit/revise/withdraw, negotiation, upload/download, status permissions |
| Platform Admin | Platform route modules | Historical MFA/billing overview subset | Unauthenticated route guard passed; two authenticated admin checks failed at login/MFA transition in latest full run | Stable isolated MFA fixture and admin CRUD, approvals, audit, recovery controls |
| Shared uploads/documents | Upload/document modules | Not exhaustive | Not run in browser; backend ownership/tenant tests passed | Owner/tenant denial, MIME/size/malware failures, storage and download audit |
| Accessibility/keyboard | Shared shell and page components | Historical semantic landmarks/headings at select widths | Semantic locators and selected responsive overflow checks passed; no axe scan | Automated WCAG scan, tab order, focus visibility, modal lifecycle and assistive technology |

## Current static checks

`frontend` configured ESLint passed and Vite production build passed. Static lint/build do not verify control effects. The build retains a Vite `__dirname` config-loader warning. See `docs/qa/PHASE16_UI_CONTROL_COVERAGE.md` for the prior partial matrix; it does not cover all 54 current route path declarations.
