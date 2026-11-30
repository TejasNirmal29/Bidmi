# Phase 12 Data Preservation Plan

## Principles

Historical migration SQL is immutable once its deployment status is unknown. Do not edit, reorder, delete, baseline, or mark it applied. No release proceeds from the current dirty checkout. No destructive SQL, migration, or customer-data modification was performed in Phase 12.

## Preservation by operation class

| Data at risk | Required preservation before any authorized rollout | Preferred remediation |
|---|---|---|
| Notifications orphaned from users; orphan actor/submitter IDs | Count and export source rows plus identifiers and parent context; record checksums and owner disposition. | Resolve ownership or retain original actor/user IDs in an audit side table before enforcing nullable FKs. |
| Quotation warranties, evaluation scores, clarifications, bid rounds, losing quotes/rankings | Export full rows with children, attachment references, decision/award/PO links, stable IDs, row counts and hashes. | Retain read-only archive tables or immutable encrypted export; only contract old schema after procurement/legal retention approval. |
| Tenancy conversion and platform configuration | Export every config key/value, enumerate all organization-less records, collision groups, unique keys, and old-to-new ownership mapping. | Add tenant columns and dual-read; explicitly resolve ownership before enforcing constraints. Copy all approved config keys before retiring source. |
| Duplicate PO/RFQ/quotation lines and SPEND ledger rows | Export candidates and winner/loser reasons; record amounts, timestamps, PO links and balances. | For finance, preserve a ledger archive/reversal trail; no deletion until Finance reconciles totals and approves. For line duplicates, resolve parent/business identity before uniqueness. |
| CUID-to-UUID / audit entity rewrite | Persist complete old/new ID map, FK and denormalized reference inventory, external IDs, row-count reconciliation. | Forward migration with mapping retained; validate all references and services before removing old identifiers. |
| Vendor scalar-to-array conversion | Snapshot scalar source and computed array; compare case/whitespace/null behavior and query results. | Backfill and dual-read, verify all rows, only then drop scalar in a later approved migration. |
| Procurement publication/tier snapshot changes | Capture attachment ACL/status and request/subscription tier state with owning organization and customer-impact cohort. | No entitlement cutover by migration. Preserve legacy subscription access until separate approved compatibility transition. |
| Procurement webhook/outbox/callback removal | Export event keys/payload metadata, outbox status/retry, callback IDs, attempts/errors/timestamps, subscription sync versions. | Add a durable archive or reconciliation ledger and prove operator access/retention before contract. Existing rows/access remain untouched until such transition is approved. |

## Shared environment procedure

1. Obtain environment, data-owner, DBA, security, Procurement and Finance approvals as applicable. Use an approved read-only identity for inventory.
2. Verify the exact host/port/database, authenticated role, `current_database()`, server version, and expected environment marker. Stop on identity mismatch.
3. Read migration ledger and catalog state; collect counts and key-only aggregate reports first. Avoid exporting payload/PII unless explicitly authorized and protected.
4. Capture encrypted full backup plus targeted encrypted exports and SHA-256 manifests. Verify a restore to a distinct isolated target before any write.
5. Rehearse exact release source on a representative populated disposable copy. Compare row-level mappings, ownership, FK violations, dedupe candidates, balances, visibility/authorization, and application compatibility.
6. Use expand/backfill/dual-read/validate/contract. Schedule separately reviewed forward-only cleanup only after retention and customer-impact approvals.
7. Freeze or coordinate writes, define recovery point and post-backup write handling, and execute only via approved migration pipeline with immediate stop criteria.

Never automatically convert legacy Procurement subscriptions to Core subscriptions, remove their entitlements, change organization plans, or activate Razorpay because a database migration completed.
