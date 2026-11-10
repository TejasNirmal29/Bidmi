# Final Test Results

Date: 2026-10-27. Counts below reflect the executed command and named suite; do not add overlapping test counts into a fictional unique-case total.

| Check | Result |
|---|---|
| Backend full suite on fresh isolated PG | **190 passed, 0 failed, 0 skipped** |
| Focused billing unit suite | **81 passed, 0 failed, 0 skipped** |
| Authenticated Playwright subset | **25 passed, 0 failed, 1 skipped** (production-bundle-only case) |
| Release gate | **6/6 passed** |
| Isolation policy | **5/5 passed** |
| Migration safety audit | **3/3 passed** |
| Prisma schema validation | Passed |
| Backend TypeScript check | Passed (`tsc --noEmit`, exit 0) |
| Backend production build | Passed |
| Frontend lint | Passed |
| Frontend production build | Passed (Vite emitted existing `__dirname` config-loader warning) |
| Current isolated DB migration ledger/checksums | **80/80 match**, 0 unknown rows |
| Populated migration/restore rehearsal | **24 passed, 0 failed**; synthetic DB identity, backup, integrity, and restore checks |
| Full Procurement lifecycle E2E | Not run; coverage blocker |
| Full UI control / accessibility audit | Not run; coverage blocker |
| Razorpay external test mode | Not run by design; approval/credential gate |
| Production environment/backup/restore verification | Not run; no production access/change authorized |

Frontend repository has no separate configured TypeScript-check script. ESLint reported no errors for changed E2E files; `AuthPageShell/index.jsx` is outside the active ESLint config and was reported as ignored. Build includes the shared auth shell. No axe/automated accessibility package was found in the executed check set.
