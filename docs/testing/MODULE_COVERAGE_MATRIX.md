# Module Coverage Matrix

This matrix maps application areas to test sources. A test file proves only its named assertions. It does not prove complete module acceptance.

| Module | Test evidence | Verification in this task | Coverage gaps |
|---|---|---|---|
| Authentication, registration and MFA | `backend/src/modules/auth/**`; registration and authenticated route Playwright specs | Backend suite 607/607; selected registration, route and Platform Admin MFA browser cases passed | Full user-account lifecycle on persistent demo DB remains incomplete |
| Organization and employee management | `backend/src/modules/organization/**`; `backend/src/lib/plan-entitlement.integration.test.mts` | Backend suite; quota tests include concurrent employee/admin limits | Persistent trial and paid account acceptance incomplete |
| Vendor management and portal | `backend/src/modules/vendor/**`; vendor portal Playwright specs | Backend suite; authenticated vendor routes tested in shards 2–3; tenant context production-bundle test passed in Phase 32 | Full vendor lifecycle beyond selected browser groups not executed |
| RFQ creation, publication and quota | `backend/src/modules/rfq/**`; `backend/src/lib/plan-entitlement.integration.test.mts`; Buyer RFQ Playwright spec | Backend suite; PostgreSQL assertions cover rollback, concurrent duplicates, retry idempotency and Basic 250 limit; Buyer/Vendor RFQ flow passed in shard 2 | Full production-like live trial UI remains blocked by missing local trial catalog |
| Bids, negotiations and awards | Quotation, negotiation and procurement test files | Backend suite; selected authenticated procurement groups passed | Unselected browser scenarios remain unverified |
| Purchase Orders and approval | Purchase Order module tests and lifecycle specs | Backend suite; shard 4 self-approval settings 3/3; Iravya Procurement PO 6/6 | Persistent manual PO workflow not run |
| Iravya Procurement | `backend/src/modules/iravya-procurement/**`; lifecycle specs | Backend suite; shard 4 PO lifecycle 6/6 | Other lifecycle scenarios beyond selected groups remain unverified |
| Billing and Basic trial | `backend/src/modules/billing/**`; trial registration, expiry, recovery and billing specs | Backend suite; shard 1 registration and production-bundle checks passed | Persistent Phase 14 DB has no trial catalog; no active-trial UI verified |
| Email and notifications | `backend/src/modules/notification/**`; outbox tests | Backend suite includes outbox lifecycle tests | Persistent runtime has no Mailpit worker |
| Analytics and reports | Report module tests and report specs, where present | Frontend lint/build passed | No complete report data-accuracy suite was run |
| RBAC and tenant isolation | `backend/src/lib/orgGuard*`; repository authorization tests | Backend suite includes cross-tenant cases; vendor route tests and tenant-context production-bundle test passed | Persistent local tenant attack acceptance not run |
| Migrations and deploy workflow | `backend/test/migration-safety.test.mjs`; `backend/test/deployment-workflow-safety.test.mjs` | Migration safety 4/4; deploy safety 11/11 | `actionlint` and Gitleaks executables unavailable |

Coverage labels distinguish source tests, database integration tests and rendered browser tests. No module is marked covered from navigation visibility alone.
