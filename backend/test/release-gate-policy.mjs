export const REQUIRED_POPULATED_SCENARIOS = Object.freeze([
  ["notification-orphans", "20260613120000_entity_counter_notification_fk"],
  ["quotation-warranty-field-loss", "20260615120000_quotation_line_warranty"],
  ["viewer-permission-and-account-status", "20260616130000_deactivate_viewer_buyers"],
  ["po-document-visibility-backfill", "20260815030000_po_document_vendor_pack"],
  ["po-line-snapshot-and-active-uniqueness", "20260815140000_po_line_description_active_unique"],
  ["weighted-score-removal", "20260817120000_drop_weighted_evaluation_scores"],
  ["clarifications-removal", "20260817140000_drop_clarifications_open_negotiations"],
  ["bid-round-consolidation", "20260819120000_remove_bid_rounds"],
  ["tenancy-conversion", "20260826120000_saas_tenancy_plans"],
  ["isolation-hardening-dedup", "20260827120000_isolation_hardening"],
  ["cuid-to-uuid-reference-graph", "20260827140000_cuid_to_uuid"],
  ["audit-entity-uuid-normalization", "20260827141000_audit_entity_uuid_sync"],
  ["active-timer-expiry-derivation", "20260902120000_bidding_timer_expires_at"],
  ["purchase-order-orphan-actors-and-spend-index", "20260903120000_po_submitter_fks_spend_unique"],
  ["spend-dedupe-exact-predecessor", "20260903140000_spend_unique_dedupe"],
  ["spend-dedupe-index-drift-injection", "20260903140000_spend_unique_dedupe"],
  ["vendor-primary-category-array-backfill", "20260907120000_vendor_supply_categories"],
  ["vendor-category-array-contract", "20260907123000_drop_vendor_supply_category"],
  ["actor-user-orphan-nulling", "20260907140000_actor_user_fks"],
  ["procurement-tier-snapshot-legacy-populations", "20261016190000_iravya_offer_tier_snapshot"],
  ["preexisting-offer-attachment-publication", "20261018120000_iravya_offer_attachment_publish_state"],
  ["legacy-procurement-preservation", "20261019130000_bidmi_owned_procurement"],
  ["platform-rfq-list-default-and-preservation", "20260814140000_platform_rfq_lists"],
  ["platform-department-category-default-and-preservation", "20260814170000_department_categories"],
].map(([scenarioId, migrationName]) => Object.freeze({ scenarioId, migrationName })));

export const KNOWN_DESTRUCTIVE_MIGRATIONS = Object.freeze([...new Set(REQUIRED_POPULATED_SCENARIOS.map((item) => item.migrationName))]);

export function evaluateReleaseGate(input) {
  const blockers = [];
  const { manifest, repository, evidence } = input;
  if (!manifest || !Array.isArray(manifest.entries) || manifest.entries.length !== 80) blockers.push("release manifest missing or migration count differs from the audited 80-entry chain");
  if (!repository || repository.missing?.length) blockers.push("migration directories are missing from the working tree");
  if (repository?.hashMismatches?.length) blockers.push("migration SQL SHA-256 differs from the proposed manifest");
  if (repository?.modifiedTracked?.length) blockers.push("tracked migration SQL is modified or staged");
  if (repository?.unreviewedDestructive?.length) blockers.push(`unreviewed destructive SQL detected: ${repository.unreviewedDestructive.join(", ")}`);
  const untracked = repository?.untracked ?? [];
  const source = evidence?.source;
  if (source?.approved !== true || source.manifestSha256 !== manifest?.sha256 || source.revision !== manifest?.revision) blockers.push("release source approval is missing or does not match the exact manifest and revision");
  const approvedUntracked = source?.approvedUntrackedMigrations ?? {};
  for (const name of untracked) {
    const hash = manifest?.entries?.find((entry) => entry.name === name)?.sha256;
    if (!hash || approvedUntracked[name] !== hash) blockers.push(`untracked migration lacks explicit name-and-hash approval: ${name}`);
  }
  if (source?.approvedUntrackedMigrations && Object.entries(source.approvedUntrackedMigrations).some(([name, hash]) => manifest?.entries?.find((entry) => entry.name === name)?.sha256 !== hash)) blockers.push("approved untracked migration list contains a missing name or mismatched hash");

  const environment = evidence?.environment;
  if (!environment?.authorizationRef || environment.identityVerified !== true || environment.ledgerComplete !== true) blockers.push("authorized environment identity and complete migration-ledger evidence are required");
  if (!environment?.postgresVersion || !environment?.databaseIdentity || !Array.isArray(environment.applied) || !Array.isArray(environment.pending) || !Array.isArray(environment.failed) || !Array.isArray(environment.checksumMismatches)) blockers.push("environment preflight evidence is incomplete");
  if (environment?.failed?.length) blockers.push("environment contains failed or rolled-back migrations");
  if (environment?.checksumMismatches?.length) blockers.push("environment migration checksums differ from the approved release source");
  const pending = environment?.pending ?? [];
  const destructive = new Set(input.destructiveMigrations ?? KNOWN_DESTRUCTIVE_MIGRATIONS);
  if (pending.some((name) => destructive.has(name))) blockers.push("one or more destructive migrations are pending in this environment");
  if (manifest?.entries?.some((entry) => !pending.includes(entry.name) && !(environment?.applied ?? []).includes(entry.name))) blockers.push("environment migration ledger does not account for every release migration");

  const drift = evidence?.schemaDrift;
  if (drift?.approved !== true || !Array.isArray(drift.unresolved) || drift.unresolved.length) blockers.push("schema drift has not been reviewed and approved with zero unresolved differences");
  const backup = evidence?.backup;
  if (backup?.approved !== true || !backup.approvalRef || backup.restoreToSeparateTarget !== true || backup.integrityVerified !== true || !backup.retentionPolicyRef || !backup.rpo || !backup.rto) blockers.push("environment backup, separate restore proof, retention, RPO, or RTO approval is missing");
  const rehearsalRecords = evidence?.populatedRehearsals?.scenarios;
  const expectedScenarios = new Map(REQUIRED_POPULATED_SCENARIOS.map((item) => [item.scenarioId, item.migrationName]));
  const recordsById = new Map();
  const malformedScenarioIds = [];
  for (const record of Array.isArray(rehearsalRecords) ? rehearsalRecords : []) {
    if (!record || typeof record.scenarioId !== "string") { malformedScenarioIds.push("<missing-id>"); continue; }
    if (recordsById.has(record.scenarioId)) { malformedScenarioIds.push(`${record.scenarioId} (duplicate)`); continue; }
    recordsById.set(record.scenarioId, record);
  }
  const missingScenarios = [];
  const invalidScenarios = [];
  for (const { scenarioId, migrationName } of REQUIRED_POPULATED_SCENARIOS) {
    const record = recordsById.get(scenarioId);
    if (!record) { missingScenarios.push(scenarioId); continue; }
    const manifestEntry = manifest?.entries?.find((entry) => entry.name === migrationName);
    const valid = record.migrationName === migrationName
      && record.status === "PASSED"
      && record.syntheticOnly === true
      && record.targetIdentityVerified === true
      && record.beforeIntegrityVerified === true
      && record.afterIntegrityVerified === true
      && record.restoreIntegrityVerified === true
      && record.restoreVerified === true
      && /^[a-f0-9]{64}$/.test(record.backupSha256 ?? "")
      && /^[a-f0-9]{64}$/.test(record.migrationSqlSha256 ?? "")
      && record.migrationSqlSha256 === manifestEntry?.sha256;
    if (!valid) invalidScenarios.push(scenarioId);
  }
  for (const id of recordsById.keys()) if (!expectedScenarios.has(id)) invalidScenarios.push(`${id} (unknown)`);
  if (malformedScenarioIds.length) invalidScenarios.push(...malformedScenarioIds);
  if (missingScenarios.length) blockers.push(`populated migration scenario evidence missing: ${missingScenarios.join(", ")}`);
  if (invalidScenarios.length) blockers.push(`populated migration scenario evidence invalid: ${[...new Set(invalidScenarios)].join(", ")}`);
  if (!evidence?.populatedRehearsals?.approvalRef) blockers.push("data-owner review of populated rehearsal results is missing");
  if (!evidence?.deployment?.approvalRef) blockers.push("deployment approval reference is missing");
  return { ready: blockers.length === 0, blockers };
}
