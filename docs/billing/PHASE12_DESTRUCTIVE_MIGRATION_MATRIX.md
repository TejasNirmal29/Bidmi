# Phase 12 Destructive Migration Matrix

This matrix covers the 23 migrations in the fail-closed release gate's reviewed-risk set. “Rehearsed” means synthetic data was inserted at the exact predecessor schema, the target SQL was applied, before/after state was checked, and a backup was restored to a separate database. It is not customer-data validation.

| Migration | Destructive or sensitive effect | Phase 12 evidence | Release handling |
|---|---|---|---|
| `20260613120000_entity_counter_notification_fk` | Deletes notifications with missing users before adding FK. | Rehearsed: 1 orphan removed, 1 valid row retained; separate restore verified. | Count/export orphans per target; owner approval. |
| `20260615120000_quotation_line_warranty` | Drops delivery-days field. | Not rehearsed in Phase 12. | Export values; confirm retention requirement. |
| `20260616130000_deactivate_viewer_buyers` | Changes VIEWER permissions and deactivates hard-coded identities. | Not rehearsed in Phase 12. | Identify affected accounts and approve access change. |
| `20260815030000_po_document_vendor_pack` | Backfills vendor visibility for selected document types. | Not rehearsed in Phase 12. | Security review of effective document ACLs. |
| `20260815140000_po_line_description_active_unique` | Backfills snapshots and adds filtered uniqueness. | Not rehearsed in Phase 12. | Duplicate preflight; preserve source values. |
| `20260817120000_drop_weighted_evaluation_scores` | Drops scoring weights and historical scores. | Rehearsed: five score/weight columns removed; ranking identity and amount retained; restore verified. | Export score history if required; explicit procurement approval. |
| `20260817140000_drop_clarifications_open_negotiations` | Drops clarification history/type and RFQ flag. | Rehearsed: clarification row/table/type and flag removed; RFQ retained; restore verified. | Retention and dispute-history approval. |
| `20260819120000_remove_bid_rounds` | Deletes non-selected quotations/rankings and drops bid-round schema. | Rehearsed: 3 quotes/lines and 2 rankings reduced to selected revised quote/line and ranking; restore verified. Fixture did not cover awards/PO dependencies or every quote child. | Incomplete coverage; archive and business approval remain release blockers. |
| `20260826120000_saas_tenancy_plans` | Assigns tenants, changes uniqueness/status representation, drops platform config after selected copy. | Rehearsed: one synthetic config/user/vendor/RFQ/notification/counter; selected settings copied, rows tenant-assigned, config table dropped; restore verified. No collision population tested. | Full settings/ownership/collision reconciliation required. |
| `20260827120000_isolation_hardening` | Deletes duplicate lines and infers budget transaction tenant ownership. | Rehearsed: duplicate RFQ/quotation lines removed and transaction assigned; restore verified. | Review ambiguous ownership and duplicate losers per target. |
| `20260827140000_cuid_to_uuid` | Rewrites identifiers across tables. | Not rehearsed in Phase 12. | Full reference map, external-ID and lock review. |
| `20260827141000_audit_entity_uuid_sync` | Rewrites audit entity IDs/types. | Not rehearsed in Phase 12. | Audit provenance reconciliation required. |
| `20260902120000_bidding_timer_expires_at` | Derives active timer expirations. | Not rehearsed in Phase 12. | Timezone/boundary comparison required. |
| `20260903120000_po_submitter_fks_spend_unique` | Nulls missing PO actor references and adds uniqueness. | Not separately populated-rehearsed in Phase 12. | Exact orphan and duplicate preflight required. |
| `20260903140000_spend_unique_dedupe` | Deletes duplicate SPEND ledger rows. | Exact migration chain rehearsed: predecessor unique index prevented duplicates; separately, controlled index-drift injection demonstrated one older duplicate deleted and newer retained. Both restored separately. | Drift injection is not exact-chain behavior proof. Finance ledger reconciliation remains a hard blocker. |
| `20260907120000_vendor_supply_categories` | Backfills scalar category into array. | Not rehearsed in Phase 12. | Compare scalar-to-array mappings and edge cases. |
| `20260907123000_drop_vendor_supply_category` | Drops legacy scalar category. | Not rehearsed in Phase 12. | Dual-read/backfill completeness and owner approval. |
| `20260907140000_actor_user_fks` | Nulls orphan actor IDs before FKs. | Not rehearsed in Phase 12. | Export unresolved attribution and reconcile owners. |
| `20261016190000_iravya_offer_tier_snapshot` | Writes stored tier snapshots. | Not rehearsed in Phase 12. | Keep authorization cutover disabled; validate every legacy tier. |
| `20261018120000_iravya_offer_attachment_publish_state` | Marks existing attachments published. | Not rehearsed in Phase 12. | Buyer visibility/ACL review required. |
| `20261019130000_bidmi_owned_procurement` | Drops Procurement webhook/outbox and callback/retry evidence; normalizes request statuses. | Separate Phase 11 rehearsal passed: synthetic subscription/request/offer retained; webhook/outbox and callback metadata loss measured; backup restore verified. | Shared counts unknown; additive archival/retention and approval required. |
| `20260814140000_platform_rfq_lists` | Alters RFQ list schema/data. | Not populated-rehearsed in Phase 12. | Review exact SQL and populated references. |
| `20260814170000_department_categories` | Alters department/category schema/data. | Not populated-rehearsed in Phase 12. | Review exact SQL and populated references. |

## Coverage summary

Eight Phase 12 cases passed, plus the separate Phase 11 Procurement migration rehearsal. Several entries in the release gate's 23-migration required list therefore remain without Phase 12 populated evidence. The gate must remain closed until every required migration has representative evidence or its risk classification is reviewed and formally approved. No shared database was read or changed.
