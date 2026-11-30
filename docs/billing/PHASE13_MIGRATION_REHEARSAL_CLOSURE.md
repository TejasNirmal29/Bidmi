# Phase 13 Migration Rehearsal Closure

## Status: INCOMPLETE — no release evidence

The Phase 13 runner extends the isolated populated migration suite to 24 named scenarios. The Phase 12 risk matrix counted 23 distinct migration directories; Phase 13 requires 24 scenario records because the SPEND deduplication migration is exercised twice: once with its exact predecessor index and once with a disposable injected index-drift condition. Scenario count is not migration-directory count. Each scenario requires an isolated synthetic target, identity verification, before/after constraint-integrity checks, a pre-migration archive, and a separate restore verification. No shared database was used or modified.

Two partial run artifacts are preserved as evidence, not as passing reports:

| Run | Completed scenarios | Blocker |
|---|---:|---|
| `phase13-e2feaf5a-3e0e-433b-b159-6fc71cc9d49b` | 10 | Fixture attempted to use `organizations` before the tenancy migration created that table. |
| `phase13-6353d581-a837-4ee0-993a-b1837fcd2771` | 10 | Fixture inspected `sendToVendor` before the target migration created the column. |

Those assumptions were corrected in the runner after each failed rehearsal. The next full rerun was not executed: the required elevated operation was rejected by the approval reviewer after the account usage limit was reached. The action did not run. This gate must not be bypassed by running equivalent cluster operations under a less-restricted path.

The 10 completed cases in each partial run are repeated evidence for the early scenarios; neither artifact closes any of the 24 required scenarios as a complete suite. The release gate correctly rejects partial records. Earlier Phase 11/12 passes remain historical, separately scoped evidence and are not silently carried forward as Phase 13 completion.

## Remaining work

After the reviewer limit/approval condition clears, execute `npm run test:migrations:phase13` from `backend/`, preserve the resulting per-run artifact, review every scenario and archive restore, then rerun the release gate. Any new fixture failure requires a source fix followed by a complete run; do not edit partial JSON to mark a case passed.

No migrations were applied to development, staging, or production. No migration SQL was rewritten or deployed.
