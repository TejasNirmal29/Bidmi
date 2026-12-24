import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsPath = path.resolve(testDir, "../prisma/migrations");
const docsPath = path.resolve(testDir, "../../docs/billing/PHASE11_MIGRATION_INVENTORY.md");
const reviewedLossyMigrations = new Set([
  "20260613120000_entity_counter_notification_fk",
  "20260615120000_quotation_line_warranty",
  "20260616130000_deactivate_viewer_buyers",
  "20260815030000_po_document_vendor_pack",
  "20260815140000_po_line_description_active_unique",
  "20260817120000_drop_weighted_evaluation_scores",
  "20260817140000_drop_clarifications_open_negotiations",
  "20260819120000_remove_bid_rounds",
  "20260826120000_saas_tenancy_plans",
  "20260814140000_platform_rfq_lists",
  "20260814170000_department_categories",
  "20260827120000_isolation_hardening",
  "20260827140000_cuid_to_uuid",
  "20260827141000_audit_entity_uuid_sync",
  "20260902120000_bidding_timer_expires_at",
  "20260903120000_po_submitter_fks_spend_unique",
  "20260903140000_spend_unique_dedupe",
  "20260907120000_vendor_supply_categories",
  "20260907123000_drop_vendor_supply_category",
  "20260907140000_actor_user_fks",
  "20261016190000_iravya_offer_tier_snapshot",
  "20261018120000_iravya_offer_attachment_publish_state",
  "20261030130000_dynamic_plan_catalog",
  "20261109170000_billing_period_utc_timestamps",
  "20261110120000_basic_30_day_trial_plan",
  "20261118120000_billing_invoice_timestamptz",
  "20261122140000_webhook_provider_timestamp_utc",
  "20261201120500_website_aligned_subscription_policy",
  "20261211120000_remove_white_label_plan_feature",
  "20261211160000_fix_scheduled_plan_price_id_type",
  "20261212120000_backfill_active_plan_price_tax_policy",
  "20261213120000_builtin_basic_free_trial",
  "20261214120000_recurring_terms_and_gst_exclusive_pricing",
  "20261214123000_fix_v2_utc_effective_timestamps",
  "20261214130000_gst_inclusive_razorpay_checkout_amounts",
  "20261214140000_update_plan_pricing_999_2499_4999",
  "20261215120000_restore_24999_49999_99999_pricing",
  "20261216120000_remove_organization_slugs",
]);

function removeSqlComments(sql) {
  return sql.replace(/--[^\r\n]*/g, "");
}

test("all checked-in migration directories are ordered and PostgreSQL-only", async () => {
  const names = (await readdir(migrationsPath, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  assert.equal(names.length, 150, "the integrated trial, PO self-approval, universal procurement, recurring subscription, plan price catalog, and organization-ID chain currently contains 150 migrations; update the audit on chain change");
  assert.ok(names.includes("20261031150000_iravya_vendor_quote_revisions"), "the additive quote revision migration must remain in the audited chain");
  assert.ok(names.includes("20261101120000_iravya_vendor_quote_attachments"), "the additive quote attachment migration must remain in the audited chain");
  assert.ok(names.includes("20261102120000_iravya_tier_price_tax_configuration"), "the additive per-tier Vendor and GST configuration migration must remain in the audited chain");
  assert.ok(names.includes("20261103130000_billing_invoice_issuance_foundation"), "the additive invoice issuance foundation must remain in the audited chain");
  assert.ok(names.includes("20261103140000_billing_invoice_reconciliation"), "the invoice reconciliation outbox and approved policy configuration migration must remain in the audited chain");
  assert.ok(names.includes("20261103150000_billing_provider_state_fence"), "the additive provider state fencing migration must remain in the audited chain");
  assert.ok(names.includes("20261108120000_allow_approved_unlinked_billing_price"), "approved-but-unlinked price support must remain in the audited chain");
  assert.ok(names.includes("20261109170000_billing_period_utc_timestamps"), "UTC billing periods must remain in the audited chain");
  assert.ok(names.includes("20261110120000_basic_30_day_trial_plan"), "the additive BASIC trial catalog update must remain in the audited chain");
  assert.ok(names.includes("20261118120000_billing_invoice_timestamptz"), "invoice timestamp conversion must remain in the audited chain");
  assert.ok(names.includes("20261122140000_webhook_provider_timestamp_utc"), "webhook provider timestamp conversion must remain in the audited chain");
  assert.ok(names.includes("20261202183000_add_trial_welcome_acknowledged_at"), "the additive trial welcome acknowledgement migration must remain in the audited chain");
  assert.ok(names.includes("20261203120000_org_po_self_approval"), "the additive organization PO self-approval migration must remain in the audited chain");
  assert.ok(names.includes("20261208120000_universal_iravya_plan"), "the additive universal Iravya plan enum migration must remain in the audited chain");
  assert.ok(names.includes("20261211120000_plan_price_admin_flow"), "the additive plan price and organization assignment migration must remain in the audited chain");
  assert.ok(names.includes("20261211120000_remove_white_label_plan_feature"), "the legacy White Label plan feature removal must remain in the audited chain");
  assert.ok(names.includes("20261211150000_platform_org_access_grants"), "the platform organization access grant migration must remain in the audited chain");
  assert.ok(names.includes("20261211160000_fix_scheduled_plan_price_id_type"), "scheduled plan price identifiers must remain type-compatible in the audited chain");
  assert.ok(names.includes("20261212120000_backfill_active_plan_price_tax_policy"), "the active price tax policy backfill must remain in the audited chain");
  assert.ok(names.includes("20261212170000_replacement_subscription_plan_changes"), "replacement subscription plan changes must remain in the audited chain");
  assert.ok(names.includes("20261213100000_subscription_renewal_replacements"), "subscription renewal replacements must remain in the audited chain");
  assert.ok(names.includes("20261213120000_builtin_basic_free_trial"), "the built-in Basic trial and restricted signup recovery migration must remain in the audited chain");
  assert.ok(names.includes("20261216120000_remove_organization_slugs"), "organization-ID registration links and slug removal must remain in the audited chain");
  assert.deepEqual(names, [...names].sort(), "Prisma migration directory order must remain chronological and deterministic");
  const lock = await readFile(path.join(migrationsPath, "migration_lock.toml"), "utf8");
  assert.match(lock, /provider\s*=\s*"postgresql"/);
});

test("destructive data/schema SQL is limited to the explicitly reviewed historical set", async () => {
  const dirs = (await readdir(migrationsPath, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  const detected = new Set();
  const excerpts = new Map();
  const dangerous = /\b(?:DROP\s+(?:TABLE|COLUMN|TYPE)|TRUNCATE\b|DELETE\s+FROM\b|ALTER\s+TABLE\b[^;]*?\bALTER\s+COLUMN\b[^;]*?\bTYPE\b|UPDATE\s+(?:"?\w+"?)\s+(?:AS\s+\w+\s+)?SET\b)/i;
  for (const name of dirs) {
    const file = path.join(migrationsPath, name, "migration.sql");
    const sql = removeSqlComments(await readFile(file, "utf8"));
    if (dangerous.test(sql)) {
      detected.add(name);
      excerpts.set(name, sql.split(/\r?\n/).map((line) => line.trim()).filter((line) => dangerous.test(line)).slice(0, 3).join(" | "));
    }
  }
  assert.deepEqual([...detected].sort(), [...reviewedLossyMigrations].sort(), `unreviewed migration data/schema operation detected: ${[...detected].filter((name) => !reviewedLossyMigrations.has(name)).map((name) => `${name}: ${excerpts.get(name)}`).join("; ")}`);
  const inventory = await readFile(docsPath, "utf8");
  for (const name of reviewedLossyMigrations) assert.ok(inventory.includes(name), `migration inventory must cover reviewed destructive migration ${name}`);
});

test("Procurement ownership migration deliberately retains legacy schema and data", async () => {
  const migration = removeSqlComments(await readFile(path.join(migrationsPath, "20261019130000_bidmi_owned_procurement", "migration.sql"), "utf8"));
  assert.doesNotMatch(migration, /\b(?:DROP\s+(?:TABLE|COLUMN)|TRUNCATE|DELETE\s+FROM)\b/i);
  assert.doesNotMatch(migration, /\b(?:ALTER\s+TABLE|UPDATE|INSERT\s+INTO|CREATE\s+TABLE)\b/i);
});

test("universal procurement tier migration is additive and preserves historic tiers", async () => {
  const migration = removeSqlComments(await readFile(path.join(migrationsPath, "20261208120000_universal_iravya_plan", "migration.sql"), "utf8"));
  assert.match(migration, /ALTER\s+TYPE\s+"IravyaProcurementTier"\s+ADD\s+VALUE\s+IF\s+NOT\s+EXISTS\s+'UNIVERSAL'/i);
  assert.doesNotMatch(migration, /\b(?:DROP|DELETE|TRUNCATE|UPDATE)\b/i);
});

test("Prisma schema reconciliation preserves durable external test mutation accounting", async () => {
  const migration = removeSqlComments(await readFile(path.join(migrationsPath, "20261201062814_202612011159", "migration.sql"), "utf8"));
  assert.doesNotMatch(migration, /\bDROP\s+TABLE\s+"billing_external_test_mutation_intents"\b/i);
  assert.doesNotMatch(migration, /\bDROP\s+TABLE\s+"billing_upgrade_external_test_counters"\b/i);
  const guardMigration = removeSqlComments(await readFile(path.join(migrationsPath, "20261201120600_restore_upgrade_credit_attribution_guard", "migration.sql"), "utf8"));
  assert.match(guardMigration, /CREATE\s+UNIQUE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+"billing_upgrade_reservations_attribution_single_use_idx"/i);
});
