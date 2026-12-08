# Test Case Inventory

Source inventory date: 2026-12-08. The repository has 192 test or spec files in `backend/src`, `backend/test`, `frontend/src`, and `frontend/e2e`. A generated file-level count list is available in [test-file-counts.csv](test-file-counts.csv). The source declares 716 literal `test()` or `it()` titles. Six files do not match the literal-title parser and need manual review.

This inventory separates a test's expected result from evidence that the test ran. `NOT RUN` means this task did not execute it. The full backend suite includes 607 passing cases, including the final RFQ assertions.

| Test ID | Module | File | Test name / scenario | Expected result | Actual result | Status | Skip reason |
|---|---|---|---|---|---|---|---|
| RFQ-001 | RFQ quotas | `backend/src/lib/plan-entitlement.integration.test.mts` | Failed publication rolls back quota event | RFQ remains DRAFT and no quota event persists | Passed in the full 607-case backend suite | PASS | None |
| RFQ-002 | RFQ quotas | `backend/src/lib/plan-entitlement.integration.test.mts` | Concurrent duplicate publication | One RFQ and one quota event persist | Passed in the full 607-case backend suite | PASS | None |
| RFQ-003 | RFQ quotas | `backend/src/lib/plan-entitlement.integration.test.mts` | Repeated publication retry | Retry creates no extra quota event | Passed in the full 607-case backend suite | PASS | None |
| RFQ-004 | RFQ quotas | `backend/src/lib/plan-entitlement.integration.test.mts` | Basic monthly 250-event boundary | Event 250 succeeds; event 251 fails without a write | Passed in the full 607-case backend suite | PASS | None |
| DEPLOY-001 | Deployment | `backend/test/deployment-workflow-safety.test.mjs` | Production image build waits for validation | Image build depends on reusable validation | 11/11 tests passed after the workflow gate fix | PASS | None |
| MIG-001 | Migrations | `backend/test/migration-safety.test.mjs` | Migration inventory and safety | Checked migrations are ordered and safe | 4/4 tests passed | PASS | None |
| BE-ALL | Backend | `backend/src/**/*.test.mts` | Complete isolated backend suite | Every test passes on a fresh disposable PostgreSQL database | 607 passed, 0 failed, 0 skipped, including final RFQ assertions | PASS | None |
| PW-1 | Authenticated browser | `backend/test/run-phase31-authenticated-browser.mjs`, shard 1/4 | Registration, route access, Platform MFA and production bundle | Each selected browser assertion passes | 31 passed, 0 failed, 0 skipped | PASS | None |
| PW-2 | Authenticated browser | Same runner, shard 2/4 | Authenticated browser shard 2 | Each selected browser assertion passes | 22 passed, 0 failed, 1 skipped | PASS WITH SKIP | Platform trial recovery fixture was not supplied to this shard |
| PW-3 | Authenticated browser | Same runner, shard 3/4 | Authenticated browser shard 3 | Each selected browser assertion passes | 53 passed, 0 failed, 2 production-bundle checks skipped here | PASS WITH DEFERRED CHECKS | Both skipped checks passed in Phase 32 production-bundle verification |
| PW-4 | Authenticated browser | Same runner, shard 4/4 | Authenticated browser shard 4 | Each selected browser assertion passes | 29 passed, 0 failed, 0 skipped | PASS | None |
| PW-ALL | Authenticated browser | Same runner, shards 1–4 plus Phase 32 | Complete selected Phase 31 browser regression | All selected assertions pass; intentional skips are separately accounted for | 135 passed, 0 failed, 3 shard skips; both production-bundle checks passed in Phase 32 | PASS WITH 1 FIXTURE-GATED SKIP | Platform trial recovery browser fixture was unavailable |
| FE-LINT | Frontend | `frontend/package.json` lint script targets | Lint supported frontend files | No lint errors | Passed | PASS | None |
| FE-BUILD | Frontend | `frontend/package.json` build script | Production bundle compiles | Build succeeds | Passed; 4,070 modules transformed | PASS | None |

The generated file-level inventory does not claim execution for every case. The 716 source title count is not a per-test execution mapping. See [TEST_EXECUTION_REPORT.md](TEST_EXECUTION_REPORT.md) and [TEST_COVERAGE_GAPS.md](TEST_COVERAGE_GAPS.md).
