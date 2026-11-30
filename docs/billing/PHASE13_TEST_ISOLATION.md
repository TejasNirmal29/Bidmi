# Phase 13 Test Isolation

## Database boundary

The migration rehearsal runner creates uniquely named local PostgreSQL clusters/databases and synthetic fixtures; it does not load application `.env` files. It verifies the generated instance identity before applying SQL, performs archive/restore checks, and cleans up the cluster it created. Two failed partial runs are preserved as run artifacts. No database outside those temporary clusters was used.

The next run was blocked by the approval reviewer because the elevated-operation account limit had been reached. No action ran. Do not change ports or invoke another execution path to evade the gate. Resume only when the required reviewer authorization is available.

## Browser/API boundary

The existing E2E storage-state contract is not a complete isolation harness. Before authenticated E2E, it must provide a disposable migrated backend, synthetic identities, existing auth/MFA login, isolated API URL, loopback-only browser/backend, blocked provider network, ephemeral state files, and guaranteed cleanup. The Vite-only harness is frontend isolation; it is not sufficient evidence for API or DB isolation.

## Non-goals

No production/staging/development data, real account, payment secret, live Razorpay endpoint, or shared database was touched. No migration was applied outside test-owned disposable clusters.
