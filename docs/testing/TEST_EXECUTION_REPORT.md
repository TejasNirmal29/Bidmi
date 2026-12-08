# Test Execution Report

Date: 2026-12-08. Candidate before current edits: `b0490aa44ebdb623deb0bc081a2b100610bf7b3e`.

## Verified in this task

| Check | Result | Evidence |
|---|---|---|
| Full isolated backend suite | 607 passed, 0 failed, 0 skipped | `cd backend; npm test`; fresh disposable PostgreSQL; 130 migrations applied |
| RFQ quota focused PostgreSQL suite | 7 passed, 0 failed, 0 skipped | Focused run passed. The final two assertions also passed in the later 607-case full backend run. |
| Backend typecheck | Passed | `npm run typecheck` |
| Backend build | Passed | `npm run build` |
| Frontend lint | Passed | `npm run lint` |
| Frontend production build | Passed | `npm run build`; 4,070 modules transformed |
| Migration safety | 4 passed, 0 failed, 0 skipped | `npm run test:migrations:safety-audit` |
| Deployment workflow safety | 11 passed, 0 failed, 0 skipped | `node --test test/deployment-workflow-safety.test.mjs`; Git Bash was set explicitly after Windows selected the WSL shim |
| Playwright shard 1/4 | 31 passed, 0 failed, 0 skipped | `.phase14-local/logs/phase31-shard-1.log`; registration, routes, Platform Admin MFA and production-bundle checks |
| Playwright shard 2/4 | 22 passed, 0 failed, 1 skipped | `.phase14-local/logs/phase31-shard-2.log`; Platform Admin trial recovery test had no guarded fixture |
| Playwright shard 3/4 | 53 passed, 0 failed, 2 deferred | `.phase14-local/logs/phase31-shard-3.log`; both production-bundle-only checks passed in Phase 32 |
| Playwright shard 4/4 | 29 passed, 0 failed, 0 skipped | `.phase14-local/logs/phase31-shard-4.log`; approval, procurement, security and billing groups |
| Phase 32 production bundle | 2 passed, 0 failed, 0 skipped | Authenticated Buyer session and tenant-context login checks |
| Playwright total | 135 passed, 0 failed, 3 shard skips | All shards completed; the 2 production-bundle checks passed separately; 1 trial recovery check remains fixture-gated |

## Pending or unavailable

- Gitleaks and actionlint are not installed in this shell.
- GitHub run [47608605767](https://github.com/TejasNirmal29/Bidmi/actions/runs/47608605767) shows seven failed jobs with zero steps. GitGuardian passed. GitHub provides no job logs for this run.
- The Actions usage endpoint returned 404 because the authenticated `gh` token lacks the `user` scope. The previous Actions-minute alert makes exhausted minutes likely, but the current quota and exact run failure cause are not verified.
- Do not rerun the unchanged failed GitHub workflow. Resolve the Actions budget or permission limit first.

## Existing PR status

PR #20 is open and draft at `b0490aa44ebdb623deb0bc081a2b100610bf7b3e`. The failed CI run used that commit. The current local RFQ test and deployment gate edits are not in that run.
