# BID MI Full UI Feature and Button Test Report

**Run date:** 2026-11-07  
**Scope:** Existing guarded Chromium suites and focused reruns, using synthetic users and a disposable PostgreSQL cluster. No external Razorpay, staging, shared, or production service was used.

## Isolation and runtime

- The old Phase 14 database was not reused: it was stopped and its recorded address did not match the independently observed address. The guarded runner created a new database, `bidmi_test_db2204d7cd6b4ee1`, on a dynamically selected loopback high port, checked its disposable identity, applied all 101 migrations, seeded synthetic identities, and stopped/cleaned up its cluster.
- The first default-boundary run stopped on loopback `EACCES` before migration or fixture work. The unchanged runner then executed through the approved local-test boundary.
- The full run's Vite frontend was observed at `http://127.0.0.1:62560/`. The harness stopped the API, Vite server, fake email worker and disposable database at completion. **No local URL is running now.**
- Test-mode provider actions were not made. The runner blocks external network access and uses a fake email transport for registration tests.

## Results

The full guarded Playwright run after the fixture corrections executed **68 cases: 65 passed, 1 failed, 2 skipped; exit code 1**. The one remaining failure was a stale test expectation for structurally matching synthetic plan mappings: the application correctly reported all six local mappings `VALID`, while separately reporting that provider verification was absent and checkout was not allowed.

After correcting that assertion, the affected Platform Admin/Test Mode focused run passed **8 tests, 0 failed, 1 intentional skip; exit code 0**. This included seven authenticated role cases and the Test Mode activation case. The production-bundle-only cases passed **2/2** in the full run. A focused post-fix registration run passed **1/1; exit code 0**. Buyer billing management passed **12/12** in the full run.

There is not yet a single post-final-assertion full-suite run with exit code 0. The full-run count and focused retests are kept separate rather than combined into a misleading green total.

| Feature area | Actions/scenarios exercised | Full guarded run | Focused post-fix evidence | Remaining coverage |
|---|---|---:|---:|---|
| Buyer registration and verification | Register, fake outbox email, verify link, sign in, billing landing and trial eligibility | 1 passed | Registration flow 1/1 passed | Password reset not exercised here |
| Buyer authentication and organization settings | Login, session state, settings view, role separation | 7 passed, 1 intentional skip | 7 passed, 1 intentional production-bundle skip | Session expiry/logout not explicitly tested here |
| Authenticated route access | Buyer, Vendor, Iravya Vendor and MFA Admin route batches; unauthenticated redirects | 8 passed | — | Not every route control or page action was clicked |
| Buyer billing | Subscription summary, trial state, responsive layout, keyboard focus, invoice action, checkout unavailable, plan-change messaging and cross-tenant access | 12 passed | Included in full run | Exact six commercial plan cards/prices were not asserted in this run |
| Public pricing and plans | Responsive catalog and registration navigation | 2 passed | — | Monthly/yearly switching and every card action not exhaustively clicked |
| Platform Admin plan management | Create/edit plan and keep draft prices private | 1 passed | — | Search, filters and pagination not exhaustively covered |
| Platform Admin Test Mode controls | Disable persistence, authorization denial, provider verification state and checkout gating | 1 failure on stale assertion | Focused group passed (1 Test Mode case; 7 auth cases; 1 intentional skip) | Real provider calls remain deliberately untested |
| Buyer RFQ, quotation and evaluation | Create/publish/cancel, submit quote, evaluate and award | 5 passed | — | Complete filtering/sorting variants not exhaustively covered |
| Purchase orders | Buyer approval/issuance, Vendor visibility and acknowledgement | 1 passed in UI lifecycle; 5 related workflow cases passed | — | All PO action permutations not exhaustively exercised |
| Iravya Procurement | Iravya Vendor management, tier Vendor/pricing, refresh persistence, Buyer selection, vendor-specific POs and stale concurrent save | 6 passed | — | Historical PDF immutability was not exercised by this browser run |
| Iravya mixed award | Multi-Vendor delivery tracking completion | 1 passed | — | Broader mixed-item permutations remain limited to the named fixture |
| Regular Vendor Portal | Buyer/Vendor/Iravya Vendor login layouts at five widths, route authorization, API boundaries | 19 passed, 1 intentional skip | — | Full profile, document upload and every Vendor action not exhaustively covered |
| Production-bundle browser | Authenticated Buyer session and tenant-aware login form | 2 passed | — | Separate deployment/runtime verification not performed |
| Responsive/accessibility | Billing at desktop/tablet/mobile, keyboard focus, login layouts | Included above; all executed assertions passed | — | No full WCAG audit or automated axe run in this pass |

**Coverage totals:** 14 feature areas represented in the selected existing suites. Playwright reports test-case counts; individual click/fill/action counts are not instrumented, so no exact atomic-action total is claimed. The existing route batches cover 28 Buyer route patterns, 11 Vendor route patterns and 19 Platform Admin route patterns, but route rendering does not establish that every button on those pages works.

## Confirmed defects and corrections

1. **Registration test harness omitted its outbox gate.** The test set `CUSTOMER_REGISTRATION_ENABLED=true` but omitted `EMAIL_OUTBOX_ENABLED=true`; the registration service correctly returned its unavailable state. The disposable runner now enables that gate only for its test process, where the already-running worker writes to a local fake-email capture. Focused registration passed 1/1 afterward.
2. **Disposable commercial-policy fixtures lagged the schema.** They omitted the required `enterpriseSelfService` decision, causing safe fail-closed parsing and hiding synthetic plan prices/trial state. Test fixtures now declare explicit test-only decisions: contact-sales-only in normal guarded runs and self-service only in the local fake-provider fixture intended for six-plan synthetic checkout. The Buyer billing suite passed 12/12 after this correction.
3. **Billing UI test was coupled to one button caption.** It now asserts the actual plans API says checkout is unavailable and that all rendered plan actions are disabled, independent of the role-specific caption. This retains the security assertion.
4. **Platform Test Mode test conflated local mapping consistency with provider verification.** Matching synthetic database/policy mappings correctly report `VALID`; independent provider verification remains false and checkout remains disabled. The test now checks those separate states. Focused Test Mode browser verification passed.

No application runtime or production configuration was changed. These changes are confined to the guarded runner and Playwright assertions/fixtures.

## Failures, skips and artifacts

- The initial full run, before fixes, had **63 passed, 3 failed, 2 skipped; exit 1**. Failures were registration's missing outbox flag, policy-fixture parse failure affecting trial/button expectations, and the stale mapping-status assertion.
- The post-fixture full run had **65 passed, 1 failed, 2 skipped; exit 1**. The remaining failure was only the mapping-status assertion; it passed in the focused rerun after correction.
- Both skips in each full run were intentional production-only/login-context scenarios. The separate production-bundle run executed the corresponding cases and passed **2/2**.
- Playwright printed screenshot/trace attachment paths for failures, but the full-run artifact directories were not retained after the runner exited; the current `frontend/test-results` contains run metadata only. There are no retained failure screenshots to link.
- Vite logged websocket `ECONNABORTED` messages while the guarded runner intentionally restarted its API between independent suites. Browser assertions continued and passed; this is a harness transition diagnostic, not evidence of an external or production failure.

## Not tested or blocked

- Exhaustive clicking of every visible button across every discovered route, full search/filter/sort/pagination permutations, and every create/edit/delete dialog are not covered by this pass.
- Exact display of all six live commercial plan prices and Enterprise contact-sales behavior is not verified by these browser runs.
- Full refund/credit-note behavior, all billing lifecycle transitions, external Razorpay Checkout and real Dashboard webhook delivery were not run.
- No persistent local backend, frontend or database remains running. Checkout and Live Mode remain disabled; no production action was performed.

## Verdict

**Browser UI: PARTIAL.** High-value Buyer, Vendor, Platform Admin, RFQ/PO, Iravya Procurement, billing and authorization flows were exercised with synthetic data. Focused failures were corrected and retested. The full guarded run has no final zero-failure rerun after the last assertion-only correction, and broad button-by-button coverage remains incomplete. This report does not establish Razorpay Test Mode or production readiness.
