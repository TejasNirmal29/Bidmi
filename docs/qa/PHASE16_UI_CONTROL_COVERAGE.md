# Phase 16 UI Control Coverage

Authenticated browser subset: **25 passed, 0 failed, 1 skipped**. Evidence is in `frontend/test-results-phase16-verified-20261027` and summary `docs/production/FINAL_UI_TEST_COVERAGE.md`.

| Area | Exercised evidence | Remaining coverage |
|---|---|---|
| Buyer billing | overview/history, plan state, disabled checkout, authorized API | all management and empty/error states |
| Buyer Staff | billing and Platform denial | full role matrix across all Buyer controls |
| Vendor / Iravya Vendor | login, protected routes, sourcing path, billing denial | complete sourcing, quote upload, document permissions |
| Platform Admin | MFA, billing overview, draft access/approval gates | all admin CRUD and error/recovery controls |
| Public plan selection | interval selector, incomplete BASIC, Enterprise contact, checkout blocked | complete localization and browser/device matrix |
| Layout/accessibility | four viewport widths; main landmark and semantic h1 | automated WCAG scan and assistive technology |

The request to interact with every meaningful control and run complete procurement lifecycle tests is not satisfied. No such coverage is implied by the route count.
