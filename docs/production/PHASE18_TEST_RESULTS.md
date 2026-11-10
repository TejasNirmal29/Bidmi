# Phase 18 Test Results — 2026-10-28

## Passed

| Check | Result |
|---|---|
| Backend full fresh-isolated suite | 195 passed, 0 failed, 0 skipped |
| Backend typecheck | Passed |
| Backend build | Passed |
| Frontend configured lint | Passed |
| Additional ESLint for changed E2E/config files | Passed |
| Frontend production build | Passed; existing Vite native-config `__dirname` warning |
| Prisma schema validation | Passed |
| Migration safety audit | 3/3 passed |
| Release-gate policy tests | 6/6 passed |
| Browser batch excluding procurement | 28 passed, 6 skipped, 0 failed (34 total) |
| Focused procurement workflow, earlier clean isolated run | 1 passed (19.7 sec) |

The 34-test browser batch includes the five viewport sizes (375/768/1024/1440/1920), authenticated synthetic Platform Admin MFA, and selected portal/billing checks. Six skipped cases were five billing workflow cases requiring separately supplied authenticated synthetic storage-state files and one generic production-only login test. Skips are not counted as passes.

## Failed, blocked, and unexecuted

- The earlier combined full browser run had **25 passed, 6 skipped, 1 failed**. Procurement failed at the foreign-tenant login after preceding auth-heavy cases exhausted the auth rate-limit window. No auth control was weakened.
- Latest standalone procurement rerun: blocked before login by Chromium `net::ERR_NETWORK_ACCESS_DENIED` to `127.0.0.1:5174`; same-process loopback HTTP and socket diagnostics were denied by the execution boundary. The earlier focused pass remains evidence, but current rerun is not green.
- `npm run release:check` was invoked without the required operator-approved environment evidence JSON and returned usage. Release policy unit tests passed; the actual operator evidence gate remains unrun/blocked for lack of approved evidence input.
- Axe accessibility checks, complete billing lifecycle with provider, production backup/restore, SMTP closure, and production infrastructure verification were not performed.

## Runtime and data boundary

The previously verified guarded runtime used the Phase 14 marked local cluster on `127.0.0.1:55435`, with 80/80 migrations, API on 5000 and frontend on 5174 after reserved ports forced selection. In this execution boundary, the latest direct health checks were denied, so current runtime health is **UNVERIFIED**. The local database contains accumulated synthetic E2E records from retries; counts must not be interpreted as one-run totals. No provider calls, production deployment, shared-database changes, charge, or paid entitlement activation occurred.
