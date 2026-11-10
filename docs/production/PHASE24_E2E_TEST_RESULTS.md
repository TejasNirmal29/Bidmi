# Phase 24 — Test results

## Current continuation

| Check | Result |
|---|---:|
| Backend isolated suite with 84 migrations | 216 passed, 0 failed, 0 skipped |
| Backend TypeScript typecheck | Passed |
| Frontend lint | Passed |
| Frontend production build | Passed (Vite `__dirname` warning remains) |
| Preserved Phase 14 database | Not migrated or modified |
| Enterprise inquiry, notification, entitlement, route-gate, and trial-state tests | Included in backend 216/216 |
| Phase 24 public Pricing browser tests | 3 passed, 0 failed on the final run; includes 375px layout, modal semantics, Escape dismissal, focus restoration, mocked enquiry submission and no-access message |
| Razorpay provider / tunnel | Not called or probed |

The test runner's safe launcher rejected a missing explicit backend target on first attempt. The default sandbox also denied local loopback access, and its two initial attempts were stopped without claiming test results. With approved loopback execution and dummy target `http://127.0.0.1:51002`, the final focused run used Vite port `51007` and passed all three public Pricing tests. The enquiry API was mocked, so no backend/provider call occurred in browser testing. The prior organization settings browser case passed before company type and billing email were added; final fields remain browser-unverified.

The isolated backend suite creates and cleans its own disposable PostgreSQL cluster. The latest run found and applied 84 migrations. It did not touch the preserved `bidmi_phase14_local` database.
