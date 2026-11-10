# Phase 17 Runtime Diagnostics — 2026-10-28

## PostgreSQL and application recovery

- The marked Phase 14 cluster is `J:\Iravya\Bidmi\.phase14-local\persistent-9234dbdffcb944f991396151bb5df8ca\data`. `PG_VERSION` is 18 and `pg_controldata` reported system identifier `7701228541951836008`. The marker resolves to instance `phase14-9234dbdffcb944f991396151bb5df8ca`; the online SQL identity check matched the marker, role, database, host, port, and system ID before migration status was read.
- The startup failures were not caused by an inability to create the PostgreSQL process or write the data directory. Startup logs show the server completed WAL recovery and reached “ready to accept connections.” The cluster ACL grants the current user and sandbox modify access. The original port 55435 was unavailable in an earlier attempt; a later overlapping start on 55430 logged a stale lock mismatch (`postmaster.pid` PID 5340 vs current PID 10384) and shut itself down. The cluster also retained an old `postmaster.opts` port value. No database reset, ACL change, firewall change, or security setting change was made.
- The guarded startup helper now works with the installed PowerShell runtime after replacing an unavailable static RNG API with `RandomNumberGenerator.Create()`. It reuses the marked cluster after verifying the system identifier and reports **80 migrations, schema up to date**. It selects alternate ports when needed without stopping unrelated listeners. Existing PID 1684 on port 5000 was left untouched.
- Current verified local URLs: frontend `http://127.0.0.1:5173`; backend health `http://127.0.0.1:51000/api/v1/health`; PostgreSQL `127.0.0.1:55435`, database `bidmi_phase14_local`. Provider, SMTP and entitlement activation are disabled. The stack is intentionally left running for local use.

## Playwright diagnosis

- There is no configured Playwright global setup. `node node_modules/@playwright/test/cli.js test --list` loaded config and discovered **31 tests across 5 files in about 2 seconds**. The earlier attempt used an invalid root CLI option (`--list` without the `test` subcommand); the corrected command discovers tests normally.
- Chrome is installed at `C:\Program Files\Google\Chrome\Application\chrome.exe`. `playwright install --list` could not scan the sandbox-managed `.links` directory (`ENOENT`), but this does not indicate a missing executable. Playwright launched the installed Chrome successfully in roughly 275 ms in the authenticated smoke run.
- The executable/browser and loopback test work when run with the approved local execution boundary. Unprivileged health requests from this sandbox receive Windows socket `EACCES`; escalated local execution passes browser-to-Vite and browser-to-API traffic. This is the observed environment boundary relevant to the previous runner hang. No random port was used as a diagnostic substitute; the guarded app helper chooses from a bounded range only after probing the preferred ports.
- `playwright.config.js` now bounds test (30 s), expectation (6 s), action (8 s), navigation (15 s), browser launch (15 s), and webServer startup (60 s). The authenticated Buyer smoke completed **1/1** in 10 seconds. A focused route-guard check passed **1/1**, and isolated Iravya Vendor responsive checks passed **4/4**.
- Latest full run: **23 passed, 6 skipped, 2 failed** out of 31. The two failures occurred in synthetic Platform Admin login/MFA checks: one remained on `/auth/platform-mfa`, the other on `/auth/platform`. The failure cause is not established. The earlier stale-auth Vendor route failure was fixed by clearing redux-persisted auth in the unauthenticated test; that route test passed afterward. A separate Iravya Vendor viewport timeout also passed when isolated. Browser artifacts are in `frontend/test-results/`.

## Runtime verdict

Runtime is healthy locally. Full browser verification remains partial because the complete Playwright suite is not green and authenticated Platform Admin test setup needs a stable, isolated fixture. No production or shared service was contacted.

## 2026-10-28 regression update

After adding the bounded persisted retry for definite provider rejections, backend typecheck passed and the complete fresh-isolated suite passed **195/195, 0 failed, 0 skipped**. The focused retry/no-repeat test passed **1/1**. The Playwright full-suite count above remains the latest full browser result; the Platform Admin fixture failure was not retried against the reused local DB.
