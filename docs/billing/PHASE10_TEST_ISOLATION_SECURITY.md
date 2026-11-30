# Phase 10 Test Isolation Security

## Enforced test path

`npm test` now runs `backend/test/run-fresh-isolated-tests.mjs`. It creates a new PostgreSQL cluster in a unique workspace temp directory, reserves a loopback high port, uses the synthetic `bidmi_test_runner` role, creates a `bidmi_test_*` database, assigns a per-run cluster marker, records the PostgreSQL system identifier, applies migrations only after target verification, runs the suite, stops the cluster, and removes its temporary directory in `finally`.

Before any test or test migration, `run-isolated.mjs` requires an explicit `.env.test` configuration and checks:

- numeric loopback address only, explicit high port, synthetic database and role namespace, and passwordless local credentials;
- exact database/user/port values, PostgreSQL system identifier, and per-instance `bidmi.test_instance` marker obtained from the connected server;
- only approved keys in the test config; config files must be `.env.test` files inside the workspace or OS temporary directory;
- test mode is exactly `NODE_ENV=test`; inherited application variables are not passed to child processes;
- SMTP and Razorpay credentials are blank, provider mode and approval gates are disabled, and proxy variables are blank;
- outbound Node HTTP(S), `fetch`, and TCP connections are blocked except loopback and explicitly configured literal IP allowlist entries. `localhost` socket connections are pinned to IPv4 loopback.

`backend/prisma.config.ts` and `backend/src/index.mts` no longer load ambient environment files in test mode. Test migration support exposes only `prisma migrate deploy`; reset, seed, `db push`, and development/production migration commands are not available through the isolated runner.

## Regression tests

`backend/test/isolation-policy.test.mjs` proves rejection of development/default DB targets, non-loopback hosts, standard PostgreSQL ports, password-bearing targets, inherited DB/secrets, unapproved provider settings, invalid network allowlist hosts, and outbound HTTP/fetch. The full backend suite also exercised local webhook HTTP servers under the network guard.

## Limits

This is an accidental-misconfiguration barrier, not protection against a local operator who deliberately rewrites the disposable cluster marker or changes the test runner. The explicit network allowlist is empty for the fresh-suite runner. Authenticated E2E does not yet use a complete synthetic role-fixture/backend-start harness, so the same fresh cluster bootstrap is not claimed for browser API tests.
