# Phase 20 — Browser Suite Stability

## Result: combined invocation remains unstable; guarded spec batching is the current workaround

Phase 19 reproduced an auth limiter collision: the backend uses shared IP-based limits across Buyer, Vendor and MFA login routes. With all specs in one process, 26 passed, 6 skipped and 3 failed (two MFA and one Buyer login returned 429). Guarded restarts between auth-heavy spec batches reset only the local process limiter and produced 29 passed, 6 skipped, 0 failed. Production rate limits and MFA were not weakened.

Phase 20 explored a one-command serial orchestration approach, but three runner attempts stalled after starting the guarded runtime and before reporting a Playwright test result. The cause was not confirmed. No browser pass/fail/skip totals were obtained. The experimental runner was removed rather than leave an unverified test command in the repository. The guarded app was restored and verified by its launcher.

The authenticated billing storage-state files and separate billing/legacy tenant fixtures are not supplied by the guarded fixture pack. The five `billing-management.spec.js` cases self-skip without those exact states/fixture IDs. The sixth skip is a test explicitly requiring a production-mode frontend bundle. These are fixture/environment limitations, not passing coverage.

Current E2E specs: `phase14-authenticated-local.spec.js`, `procurement-workflow.spec.js`, `vendor-portal.spec.js`, `phase9-pricing-responsive.spec.js`, `public-plan-selection.spec.js`, and `billing-management.spec.js`; Playwright is single-worker (`frontend/playwright.config.js`). A stable one-command orchestrator and all-skip removal were not completed. Therefore the combined suite blocker is OPEN; separate spec evidence must not be represented as a stable monolithic run.

Recommended test design: isolated synthetic identities per auth-heavy spec, serial deterministic scheduling, and fixture-provisioned Buyer admin/staff, Platform MFA admin, foreign operation, and legacy Procurement state. Keep auth quotas and MFA identical to production. Then run the complete suite twice using the same orchestrated entry point and report per-run totals.
