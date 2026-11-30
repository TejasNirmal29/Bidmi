# Final SaaS Journey Test Report

## Automated checks

Fresh Phase 6 checks completed on 2026-10-26. Targeted tests cover the public pricing selection/login return, the Core plan-to-Procurement tier resolver, and the existing billing domain/service tests.

| Area | Status | Evidence/boundary |
|---|---|---|
| Fixed plan catalog | PASS — 2 public browser tests | Mocked synthetic backend data; mobile-sized viewport; unavailable plan behavior and safe login return verified. |
| Tier resolver | PASS — 3 unit tests | Pure mapping; no persistence/authorization cutover. |
| Core billing/service/domain suite | PASS — 169 passed, 0 failed, 8 skipped | Eight DB-backed cases skip because no `BILLING_TEST_DATABASE_URL` is configured. Test process used a non-connectable `127.0.0.1:1` URL and a temporary Node `os.userInfo` preload for Windows test-runner compatibility; no DB could be reached. |
| Buyer authenticated billing E2E | SKIPPED | Requires `PLAYWRIGHT_BILLING_BUYER_STATE` and isolated backend. |
| Platform authenticated billing E2E | SKIPPED | Requires `PLAYWRIGHT_BILLING_PLATFORM_STATE` and isolated backend. |
| Billing database integration suite | BLOCKED | No dedicated disposable migrated PostgreSQL; eight tests skipped rather than using development/shared DB. |
| Provider checkout/webhook rehearsal | Not run | No Razorpay provider call; mocked/local unit checks only. |
| Legacy migration rehearsal | Historical evidence only | See `PHASE3A_MIGRATION_REVIEW.md`; no migration applied this phase. |
| Backend TypeScript | PASS | `npm.cmd run typecheck`. |
| Prisma schema validation | PASS | `npm.cmd exec -- prisma validate`; no DB connection or migration. |
| Frontend lint | PASS | Configured targets, including Platform plan editor. |
| Frontend production build | PASS | Vite build; existing native config-loader `__dirname` deprecation warning remains. |
| Backend production bundle | PASS | `npm.cmd run build`. |
| Buyer return helper tests | PASS — 3 passed | Node test runner. |
| Platform DTO + tier mapping tests | PASS — 6 passed | Unit-level; no DB. |

The public E2E used a disposable local Vite server on `127.0.0.1:5191`, which was stopped after completion. No live/test payment calls, real identities, shared database writes, migrations, or entitlements were changed. The first backend run caught a bad Enterprise test fixture and was corrected; final full-suite run passed. A temporary platform-plan editor lint invocation initially used npm's online package path and hit cache `EPERM`; the normal configured frontend lint command then included that file and passed.
