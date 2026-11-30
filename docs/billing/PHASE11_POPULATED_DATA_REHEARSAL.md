# Phase 11 Populated-Data Rehearsal

## Result

The complete migration chain applied to a fresh database, and the pre-Procurement-destruction schema was replayed with synthetic records in a separate database. The historical Procurement migration was then applied, data changes were measured, and a pre-change backup was restored into a third database. All databases were inside one new local PostgreSQL 18 cluster with a run-specific marker, numeric loopback address, high port, synthetic role/database names, and verified system identifier. The runner deleted only its own cluster after completion.

The run completed successfully as a **synthetic data-loss demonstration**, not as proof that any shared deployment is safe. No customer records or shared DB were used.

## Database A: complete chain

- Prisma `migrate deploy`: successful.
- Migration directories found: 80.
- Successful migrations recorded in local `_prisma_migrations`: 80; zero failed/rolled-back rows and zero local file checksum mismatches.
- Database identity verified before deployment.
- Final Prisma-to-database comparison found schema drift; details are in [PHASE11_SCHEMA_DRIFT.md](./PHASE11_SCHEMA_DRIFT.md). Therefore “all migrations applied” does not mean schema and Prisma expectations are fully aligned.

## Database B: populated upgrade

The harness replayed the first 68 SQL migration files through `20261019120000_platform_procurement_offer_controls`, verified the database identity, inserted and validated synthetic rows, made a PostgreSQL custom-format backup, then applied the target `20261019130000_bidmi_owned_procurement` and the remaining 11 migration files, for 12 migrations from the target through the end.

Fixture before the destructive migration:

| Record / metadata | Count or value |
|---|---:|
| Procurement subscription | 1 (`TRIAL`, `ACTIVE`, sync version 7) |
| Service requests | 3: two `SENT_TO_RIPL`, one `DELIVERY_FAILED` |
| Offer attached to one request | 1 |
| Webhook idempotency record | 1 |
| Sync outbox record | 1 |
| Requests with RIPL callback reference | 3 |
| Requests with delivery-attempt metadata | 3 |
| Requests with last delivery error | 3 |
| Requests with sent timestamp | 3 |

After the migration:

- Procurement subscription remained `TRIAL:ACTIVE`; organization relation had zero fixture FK violations.
- All 3 service requests and the 1 offer remained.
- `SENT_TO_RIPL` with an offer changed to `RESPONSE_RECEIVED`.
- `SENT_TO_RIPL` without an offer changed to `APPROVED`.
- `DELIVERY_FAILED` changed to `APPROVED`.
- Both webhook/outbox tables were absent; all four request metadata columns and the subscription `sync_version` column were absent.
- The one webhook row, one outbox row, three callback IDs, three attempt values, three error values, three timestamps and sync version value 7 were no longer queryable.

No provider-operation/payment record existed at the historical point before this migration; Core billing/provider-operation tables are introduced later in the chain. Procurement integration data therefore cannot be correlated against that later ledger during this historical migration.

## Reproduction command

From `backend/` run:

```powershell
npm run test:migrations:procurement-rehearsal
```

The script requires installed PostgreSQL binaries and local cluster-creation permissions. It does not use `.env.development`, staging or production URLs, seeds, or app startup. It applies SQL files directly to Database B to reconstruct the exact historical cutoff, and uses Prisma `migrate deploy` for Database A.

## Limits

- Fixtures cover representative Procurement subscription, request, offer, webhook, outbox and organization references; not a production-volume benchmark or all status/JSON payload variations.
- Provider operations are absent before the cutover by migration order. Their later Core schema was checked in Database A but is not retroactively injected into the pre-cutoff database.
- The test does not establish which migration files are already applied in any shared environment or how many rows are at risk there.
- The full migration chain's fresh application is verified; populated-data behavior of every other historical destructive migration was not rehearsed with representative records. Priorities are ranked in the remediation plan.
