# BID MI Release Candidate Review (No Deployment)

**Review state:** candidate branch prepared; no files staged or committed; no push, tag, migration, or deployment performed.  
**Reviewed base:** `5ac9a39da5aa045d1e3a7ec76167725da3843f55` (original `main`).  
**Current branch:** `codex/bidmi-release-candidate-review`.

## Working tree and proposed scope

The branch was created from `main` without changing the worktree. `git status --porcelain` showed 151 tracked changes (144 modified and 7 deleted) and 162 collapsed untracked path entries. Expanding those untracked directories reveals 37,005 untracked files, predominantly local test output and private uploads; this count is not a count of candidate source files.

Path-based classification of expanded status entries (counts can overlap the broad source/docs categories where a tree contains generated material):

| Category | Entries | Candidate treatment |
|---|---:|---|
| Application source and tests | 335 | Review by feature/owner; candidate only after intended scope is confirmed |
| Database migrations | 34 | 13 correspond to the existing manifest; 21 are additions requiring reconciliation |
| Deployment/infrastructure | 9 | Review individually; include only the scoped local safety fix and approved release necessities |
| Documentation | 286 | Keep relevant maintained docs; exclude run logs and generated evidence dumps |
| Generated Prisma client | 48 | Regenerate from the reconciled schema/migrations; avoid hand-selecting generated output |
| Build/dependency/config | 7 | Review lockfile/config deltas; templates only, no credentials |
| Environment/secrets-like paths | 6 | Exclude local/test env files; values were not read or reproduced |
| Local test artifacts/logs | 35,616 | Exclude; preserve locally pending owner cleanup decision |
| Private local uploads | 802 | Exclude; do not inspect, move, or delete |
| Other/manual review | 13 | Hold for explicit classification |

### Proposed release groups (not yet approved or staged)

1. **Candidate application work:** reviewed backend/frontend changes for authentication, procurement, billing, entitlements, notifications, and supporting tests. The current diff spans multiple feature areas; no broad “all source” inclusion is recommended without feature-owner review.
2. **Candidate schema/client work:** Prisma schema, migration set after reconciliation, and regenerated Prisma client as one consistent unit.
3. **Candidate deployment safety fix:** `.github/workflows/deploy.yml` plus its focused workflow safety test, subject to the normal workflow-owner approval.
4. **Candidate local integration support:** isolated Compose/config *examples* only if the release owner wants them; they are not required for production runtime and must not contain credentials.
5. **Hold/exclude:** private uploads, local PostgreSQL/test-cluster artifacts, Playwright/test logs/results, debug logs, temporary env files, caches, and all other-app/unrelated work until identified by an owner.

No individual application file is marked approved for release in this review. This is a proposal for review, not a staging manifest.

### Exact proposed file-level manifest

The exact path-level proposal is [BIDMI_PROPOSED_RELEASE_FILE_MANIFEST.tsv](BIDMI_PROPOSED_RELEASE_FILE_MANIFEST.tsv), SHA-256 `e80fef8b8203d733bf2e382b7829d1606de72fa4701c5ef9c62882dc98f0cd10`. It has 462 rows: all 101 migration SQL files and 361 changed/new application, test, configuration, infrastructure, and selected maintained-document entries. Of the migration entries, 67 are tracked baseline files and 34 are untracked additions (13 present in the prior 80-entry proposed manifest, plus 21 not present there). The other 361 rows are the proposed worktree delta. Each row records Git state, proposed feature, architectural dependencies, and review note. Every row remains `PROPOSED — OWNER APPROVAL REQUIRED`; it is not a staging instruction. Local generated Prisma output, environment files, logs, Playwright result directories, caches, and uploads are excluded. The current generated Prisma files are specifically held until the schema and migration set are approved and the client can be regenerated from that schema.

The manifest is the proposed delta against base `5ac9a39da5aa045d1e3a7ec76167725da3843f55`; unchanged application files are supplied by that base. It maps changed source files to their owning feature/layer and contract dependencies; it is not an import-graph proof. The owner should approve or edit this exact list before staging. Cross-feature work not clearly covered by the named application areas remains held for its owner. Incomplete commercial behavior stays gated: plan-change requests remain review-only, the 30-day trial has no commercial approval, and tax/invoice checkout behavior remains approval-dependent. Razorpay plan ownership is unverified.

## Migration reconciliation

The approved source manifest at `docs/billing/PHASE12_RELEASE_SOURCE_MANIFEST.md` contains 80 migration directory names. Current tree has 101 directories: all 80 manifest entries exist, none are missing, and 21 additional directories are unlisted. This check was read-only. The release manifest was not regenerated.

The additional directories in timestamp order are:

| Migration | Primary effect / review concern |
|---|---|
| `20261028120000_organization_billing_profile` | Adds organization billing profile fields. |
| `20261028130000_enterprise_inquiries` | Adds enterprise inquiry status/table and idempotency/index constraints. |
| `20261028140000_idempotent_enterprise_notifications` | Adds notification deduplication key and uniqueness. |
| `20261028150000_billing_entitlement_enforcement` | Adds `billingEnforced` default false; verify enforcement rollout behavior. |
| `20261028160000_customer_registration` | Adds registration structures and an internal disabled onboarding plan using conflict-safe insert. |
| `20261028190000_email_outbox` | Adds outbox structures, indexes, FK and claim token; FK cascade behavior merits retention review. |
| `20261029120000_customer_plan_change_requests` | Adds plan-change request table, idempotency and open-request uniqueness. |
| `20261029130000_plan_change_review_lifecycle` | Expands states and open-request uniqueness; coordinate with prior migration. |
| `20261030120000_plan_procurement_entitlements` | Seeds procurement entitlement mappings and limits; verify intended tier and visibility. |
| `20261030125000_add_diamond_procurement_tier` | Adds `DIAMOND` enum value; ensure database version/enum migration compatibility. |
| `20261030130000_dynamic_plan_catalog` | Alters/seeds plan catalog and procurement tiers; creates unapproved GST-exclusive draft prices (BASIC ₹1,999/₹19,990, BUSINESS ₹5,999/₹59,990, ENTERPRISE ₹14,999/₹149,990); no provider IDs. These drafts differ from later proposed gross prices and must remain non-checkoutable until reconciled and approved. |
| `20261031120000_iravya_item_vendor_po_link` | Adds fulfillment vendor and legacy purchase-cost fields/check/FK. |
| `20261031130000_iravya_customer_price_gst_flag` | Adds customer-price GST-inclusion flag. |
| `20261031140000_allow_vendor_link_without_private_po_cost` | Relaxes constraint to allow vendor link without private cost; verify API/PO privacy and authorization invariants. |
| `20261031150000_iravya_vendor_quote_revisions` | Adds offered quantity and quote revision records/uniqueness. |
| `20261101120000_iravya_vendor_quote_attachments` | Adds attachment metadata arrays; review upload policy and stored-path handling. |
| `20261102120000_iravya_tier_price_tax_configuration` | Adds procurement tax rules and offer/PO tax fields; verify legacy compatibility and that approval checks remain intact. |
| `20261103120000_purchase_order_vendor_snapshot` | Adds Vendor name snapshot for issued PO integrity. |
| `20261103130000_billing_invoice_issuance_foundation` | Adds invoice issuance lease/storage/hash constraints and index. |
| `20261103140000_billing_invoice_reconciliation` | Adds payment/org reconciliation job constraints, number series and tax jurisdiction policy tables. |
| `20261103150000_billing_provider_state_fence` | Adds provider state timestamps to subscriptions/payments for stale-event fencing. |

All 21 are untracked local files, not approved production history. Their SQL SHA-256 inventory was recorded during review; the release owner should attach a signed/checksummed migration review artifact before approval. Ordering is lexicographic timestamp order, but that alone does not establish safe dependencies. Required evidence before reconciliation: clean disposable-database replay from the approved baseline; schema diff; data-impact and lock-duration review; FK/index/enum compatibility; backfill/rollback limitations; owner sign-off for each seed/update and tax/billing policy; confirmation of migration history on the target environment. No production database was accessed.

### Individual review of the 21 additions

The proposed full 101-entry name/hash list is [BIDMI_PROPOSED_101_MIGRATION_MANIFEST.tsv](BIDMI_PROPOSED_101_MIGRATION_MANIFEST.tsv), SHA-256 `40be6ad3b6a35889fb219266ed247914fc14a313b9ad07507c4b323fb7c17e61`. It is a review artifact, not an edit to the approved 80-entry manifest.

| Migration | Dependencies and order | Data, constraints, indexes, enum impact | Existing-data, lock/rollback, required approval |
|---|---|---|---|
| `20261028120000_organization_billing_profile` | Additive organization fields; no new-migration predecessor. | Adds nullable company type and billing email; no seed/backfill/index. | Existing rows remain null. Brief table DDL lock; reversible before use. Buyer billing owner approves fields and collection purpose. |
| `20261028130000_enterprise_inquiries` | Uses existing PostgreSQL enum/table infrastructure. | Adds status enum/table, unique idempotency key and status/email indexes. | No prior inquiry rows. Table/index creation; drop loses inquiries. Product owner approves retention and idempotency scope. |
| `20261028140000_idempotent_enterprise_notifications` | Follows existing notifications table. | Adds nullable dedupe key and unique index. | Existing rows receive null, which does not conflict under PostgreSQL unique semantics. Index build can lock; drop is reversible. Notification owner approves dedupe semantics. |
| `20261028150000_billing_entitlement_enforcement` | Existing organizations table. | Adds `billingEnforced BOOLEAN NOT NULL DEFAULT false`. | Existing organizations remain unenforced. Metadata DDL lock on supported PostgreSQL; dropping later loses rollout state. Billing owner must approve enablement policy separately. |
| `20261028160000_customer_registration` | Uses existing plans table. | Adds registration table, unique email/slug/token indexes, expiry index; inserts `ONBOARDING_PENDING` with capabilities off and `ON CONFLICT(code) DO NOTHING`. | New table; an existing conflicting plan code is preserved, not reconciled. Seed is not safely reversible once referenced. Auth/privacy owner approves retention and placeholder semantics. |
| `20261028190000_email_outbox` | Requires organizations and PostgreSQL enum support. | Adds enum/table, idempotency and retry indexes, org FK with `ON DELETE CASCADE`, then claim token. | No existing outbox records. New table/index/FK locks; rollback destroys queued/sent history, and org deletion will cascade records. Email/data-retention owner approval required. |
| `20261029120000_customer_plan_change_requests` | Requires plans/subscriptions/users existing in baseline. | Adds request table, org/idempotency unique key, open-request partial unique index, status index. | New table starts empty. Rollback loses review history. Finance/Product must approve review-only state semantics. |
| `20261029130000_plan_change_review_lifecycle` | Must immediately follow `20261029120000_customer_plan_change_requests`. | Replaces status check and partial unique index to include APPROVED/PROCESSING as open. | Fresh chain has no rows yet; on populated deployment, duplicate open states can make unique-index recreation fail. Index rebuild has lock impact; rollback requires restoring old allowed states/index. Product/Finance approval needed. |
| `20261030120000_plan_procurement_entitlements` | Requires canonical plans and `IravyaProcurementTier` enum. | Creates FK/unique `planId`/positive-limit constraint and seeds enabled BASIC/SILVER(15), BUSINESS/GOLD(25), ENTERPRISE/PLATINUM(50); visibility false, catalogs empty; conflicts preserve rows. | Seeds affect available entitlements for new lookups. Table/index creation; rollback removes mappings. Procurement/Product owner approves tier/quota defaults. |
| `20261030125000_add_diamond_procurement_tier` | Must precede migrations that cast/use `DIAMOND`; currently precedes dynamic catalog. | Appends enum value with `IF NOT EXISTS`. | No row rewrite. Enum value removal is not safely reversible; verify PostgreSQL version and enum rollout compatibility. Product owner approves mapping. |
| `20261030130000_dynamic_plan_catalog` | Requires plan columns, procurement entitlement table and `DIAMOND` enum from earlier migrations. | Adds publication/default/trial/sales-assisted fields and checks/indexes; updates catalog visibility/default/trial; updates entitlements; adds six unapproved `GST_EXCLUDED` price drafts with null provider IDs: ₹1,999/₹19,990 BASIC, ₹5,999/₹59,990 BUSINESS, ₹14,999/₹1,49,990 ENTERPRISE. | Existing plan metadata and entitlement rows are updated; scans/updates can hold table locks. Reversal cannot reconstruct previous admin-edited values without an audited pre-migration snapshot. Drafts differ from proposed gross prices and must stay non-checkoutable until Finance/Tax/Product approval and explicit reconciliation. |
| `20261031120000_iravya_item_vendor_po_link` | Requires `iravya_service_request_items` and vendors. | Adds nullable fulfillment vendor/cost/GST/currency fields, RESTRICT FK, value consistency check and index. | Existing rows stay null and satisfy check. Table alteration/index lock; remove only before usage. Procurement owner approves data model and privacy boundary. |
| `20261031130000_iravya_customer_price_gst_flag` | Follows Iravya item pricing fields. | Adds `customer_price_includes_gst NOT NULL DEFAULT false`. | Existing items become exclusive treatment by default; this is a business interpretation, not just storage. DDL lock; tax owner must approve the default before rollout. |
| `20261031140000_allow_vendor_link_without_private_po_cost` | Replaces check created in `20261031120000_iravya_item_vendor_po_link`. | Allows vendor link with null private purchase cost while retaining all-null and complete-cost shapes. No new index. | No data rewrite; constraint validation may scan/lock. Rollback can fail if new-shape rows exist. Procurement/security owner confirms PO cost remains private and write permissions are correct. |
| `20261031150000_iravya_vendor_quote_revisions` | Requires Iravya sourcing table. | Adds quantity/discount/shipping/date/revision defaults and revisions table with unique source/revision and submitted index. | Existing sourcing rows receive zero-valued defaults; zero may be semantically misleading. DDL/default effects need populated-data review. Rollback loses revision history. Procurement owner approves historical defaults and lifecycle. |
| `20261101120000_iravya_vendor_quote_attachments` | Requires sourcing and quote-revision tables. | Adds JSONB attachment arrays defaulting to `[]`. | Existing rows receive empty arrays; no file copy/backfill. Table DDL/update may lock. Rollback removes metadata, not stored files; security/storage owner approves attachment lifecycle. |
| `20261102120000_iravya_tier_price_tax_configuration` | Requires offers, PO lines, users and vendors. | Adds tax enums/rule table, approval checks, offer vendor/model/GST/FKs/indexes, PO tax snapshot columns. | Existing offers default to legacy financial model; tax fields/rules remain unset, no tax rule is seeded. Table DDL/FK/index validation impact; rollback loses tax configuration. Tax owner must approve classification/rate/jurisdiction before use. |
| `20261103120000_purchase_order_vendor_snapshot` | Requires purchase orders. | Adds nullable Vendor name snapshot; no backfill. | Historical issued POs remain without snapshot; no invented names. Low-cost DDL lock. Do not auto-backfill; Procurement/legal owner must approve authoritative issuance-record procedure. |
| `20261103130000_billing_invoice_issuance_foundation` | Requires billing invoices and PostgreSQL trigger/function support. | Adds storage/hash/lease fields, checks and index, immutable snapshot trigger; issued-document check is `NOT VALID`, so legacy rows are not validated by this migration. | No invoice data backfill. Trigger protects future snapshot mutation; DDL lock. Rollback must preserve existing documents/records; no PDF regeneration. Finance/tax issuer and numbering approval remain prerequisites to issuance. |
| `20261103140000_billing_invoice_reconciliation` | Requires payment transactions and organizations; follows invoice foundation. | Adds composite unique payment/org index, unique reconciliation job per payment, BIDMI-only check/FKs, number series default unapproved, jurisdiction policy rows default unapproved. | No policy/series records seeded. Unique index can fail if duplicate payment IDs/org pairs exist; creation locks tables. Do not issue invoices until issuer, numbering and tax policies are approved. |
| `20261103150000_billing_provider_state_fence` | Requires organization subscriptions and payment transactions; final additive migration. | Adds nullable provider event/creation timestamps; no index or backfill. | Existing states remain unchanged; brief table DDL locks. Rollback loses fencing timestamps, so only before provider events are persisted. Billing owner validates out-of-order transition semantics. |

The all-101 fresh disposable replay below verifies syntax and dependency order on an empty PostgreSQL 18 cluster. It does **not** verify populated-target uniqueness, lock duration, target migration history, rollback safety, or business approval.

## Deployment workflow safety

The local workflow diff removes `fuser -k` port killing, replaces the suggested `sudo fuser -k` command with an abort-and-investigate instruction, and removes host-wide `docker image prune -f`. It therefore avoids killing an arbitrary process and pruning images used by other applications. The focused test `backend/test/deployment-workflow-safety.test.mjs` asserts these protections.

The workflow remains a push-to-`main` deployment trigger and targets `/opt/bidmi` with persistent data under `/mnt/racca-data/bidmi`; it was not executed. Workflow text scopes Compose operations to the BID MI project and performs a pre-migration backup for non-first deploys. Migration-failure restore is present, but there is no verified post-migration application rollback procedure or evidence that the backup can be restored. Server, process ownership, Nginx/TLS, backups, health checks, and isolation from other applications remain **NOT VERIFIED**. Treat this as a useful local safety fix, not deployment authorization.

## Verification performed

| Check | Result |
|---|---|
| Release source manifest versus migration directories | 80/80 listed entries present; 21 unlisted extras; exit 0 |
| `node --test backend/test/deployment-workflow-safety.test.mjs backend/test/release-gate-policy.test.mjs` | 7 passed, 0 failed, 0 skipped; exit 0 |
| Fresh disposable PostgreSQL replay of migrations | `node test/run-fresh-isolated-tests.mjs --migrations-only` from `backend/`: 101 migrations applied successfully on PostgreSQL 18; runner stopped and removed only its own temporary cluster; exit 0. Initial sandbox attempt hit loopback `EACCES` (exit 1); identical command succeeded through the authorized host-side boundary. |
| `node --test backend/test/migration-safety.test.mjs backend/test/deployment-workflow-safety.test.mjs backend/test/release-gate-policy.test.mjs` | 10 passed, 0 failed, 0 skipped; exit 0 |
| Prisma schema validation | Passed using an unreachable synthetic connection value; no database connection attempted; exit 0 |
| Fresh migration runner syntax | `node --check test/run-fresh-isolated-tests.mjs` passed; exit 0 |
| `git diff --check -- .github/workflows/deploy.yml` | Passed; exit 0 |
| Whole-tree `git diff --check` | Not clean: pre-existing whitespace warnings in generated Prisma output and `frontend/src/views/Buyer/IravyaProcurement/RequestFormFields.jsx`; CRLF conversion warnings also observed. No mass formatting applied. |
| Full backend/browser/build suites | Not rerun: this review made no runtime changes; earlier reports carry their own results and remain historical evidence. |
| Secret/config scan | Local env-like paths excluded without reading values; templates/examples still require review before inclusion. |
| Full application builds/typechecks/regressions | Not run: exact file scope is not approved/frozen. |

## Proposed logical commits (after approval and cleanup/isolation)

1. `feat(billing): add gated six-plan subscription and invoice lifecycle` — billing runtime/tests, schema, reconciled billing migrations, and generated client as one reviewed unit.
2. `feat(procurement): complete vendor offer and PO snapshot workflows` — procurement runtime/UI/tests and reconciled procurement migrations.
3. `feat(auth): add buyer registration and entitlement controls` — auth/entitlement runtime/tests plus their migrations.
4. `fix(deploy): refuse unsafe port/image cleanup` — workflow and its safety test.
5. `docs: record reviewed release and operational evidence` — maintained docs only, excluding logs and local artifacts.

These are logical groupings only. No commit has been created; dependency ordering and whether some groups belong in this release require owner approval.

## Release decision and required inputs

**Release candidate:** NOT READY TO STAGE. The branch exists, but the tree is not clean and no file-level inclusion approval was supplied. No changes were staged, committed, pushed, tagged, or deployed.

The migration set now has a proposed reconciliation and a successful empty-database replay, but it remains **unapproved** and target-history/populated-data compatibility is not verified. To authorize local staging/commits, the file owner must explicitly approve the exact file manifest hash above (or provide exclusions/amendments), and the database/platform owner must approve the proposed migration additions. Generated Prisma output must then be regenerated from the approved schema and the candidate manifest/build checks refreshed. Production-specific Finance/Tax/Razorpay/server approvals remain separate gates.

**Razorpay Test Mode:** NO-GO — provider/merchant ownership and six plan mappings remain independently unverified; test authorization/configuration evidence is missing.

**Staging:** NO-GO for deployment/verification. The candidate is not frozen or staged, Docker's Linux engine is unavailable at `dockerDesktopLinuxEngine`, and no authorized staging-server evidence was supplied.

**Production:** NO-GO — Finance/tax/invoice approvals, migration reconciliation, authorized deployment, server isolation, backup/restore, monitoring/worker recovery, and production payment evidence are outstanding. Live Mode remains disabled.

Next steps: approve an exact file/feature scope; reconcile the 21 migrations with the 80-entry manifest and target DB history; have Finance/tax approve prices and invoice rules; independently verify Razorpay Test Mode merchant and plans; authorize staging/server access and collect backup/restore/monitoring evidence. Then stage only that approved manifest on this branch and run the applicable final checks. No push to `main` or deployment is authorized by this review.
