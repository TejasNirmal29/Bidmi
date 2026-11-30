# Phase 13 Release Source Integrity

## Current checkout

The checkout remains a heavily modified working tree containing both tracked changes and many untracked files from earlier billing and application work. It is not a reviewed release commit. The Phase 12 inventory described 80 migration directories (67 tracked and 13 untracked at that inspection); regenerate and compare the inventory at release cut because the current checkout can change. Do not stage, discard, or normalize unrelated changes as part of Phase 13.

The two Phase 13 rehearsal JSON artifacts are explicitly partial. The runner and release-gate policy were extended to require exact scenario IDs, migration names and hashes, synthetic-only identity, integrity checks, and restore proof. `backend/test/release-gate-policy.test.mjs` passes 6/6, including rejection of missing, duplicate, unknown, and mismatched scenario evidence.

## Source controls

- The migration manifest is a proposal for the inspected working tree, not approval of source provenance or deployment order.
- All untracked migrations require exact filename and SHA-256 review by the release owner.
- Do not rewrite an already deployed migration to repair drift. Use a reviewed forward-only migration after target ledger/catalog evidence.
- Do not include secrets, local `.env` data, database exports, or real customer fixtures in release evidence.
- Recalculate migration SQL checksums from the final reviewed commit and bind approvals to that commit and manifest digest.

## Result

Source integrity is **NOT APPROVED FOR RELEASE**. A clean, reviewed source revision, exact manifest, and explicit approvals are outstanding. No shared migration or deployment was performed.
