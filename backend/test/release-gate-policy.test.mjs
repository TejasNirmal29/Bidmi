import assert from "node:assert/strict";
import test from "node:test";
import { evaluateReleaseGate, REQUIRED_POPULATED_SCENARIOS } from "./release-gate-policy.mjs";

function approvedInput() {
  const requiredMigrations = [...new Set(REQUIRED_POPULATED_SCENARIOS.map((scenario) => scenario.migrationName))];
  const entries = [
    ...requiredMigrations.map((name, i) => ({ name, sha256: i.toString(16).padStart(64, "0") })),
    ...Array.from({ length: 80 - requiredMigrations.length }, (_, i) => ({ name: `migration-${i}`, sha256: (i + 100).toString(16).padStart(64, "0") })),
  ];
  const scenarios = REQUIRED_POPULATED_SCENARIOS.map((scenario) => ({
    ...scenario,
    status: "PASSED",
    syntheticOnly: true,
    targetIdentityVerified: true,
    beforeIntegrityVerified: true,
    afterIntegrityVerified: true,
    restoreIntegrityVerified: true,
    restoreVerified: true,
    backupSha256: "a".repeat(64),
    migrationSqlSha256: entries.find((entry) => entry.name === scenario.migrationName).sha256,
  }));
  return {
    manifest: { entries, sha256: "manifest-hash", revision: "release-revision" },
    repository: { missing: [], hashMismatches: [], modifiedTracked: [], untracked: [] },
    destructiveMigrations: ["20260613120000_entity_counter_notification_fk"],
    evidence: {
      source: { approved: true, manifestSha256: "manifest-hash", revision: "release-revision", approvedUntrackedMigrations: {} },
      environment: { authorizationRef: "ENV-APPROVAL", identityVerified: true, ledgerComplete: true, postgresVersion: "PostgreSQL synthetic", databaseIdentity: "synthetic-target", applied: entries.map((x) => x.name), pending: [], failed: [], checksumMismatches: [] },
      schemaDrift: { approved: true, unresolved: [] },
      backup: { approved: true, approvalRef: "BACKUP-APPROVAL", restoreToSeparateTarget: true, integrityVerified: true, retentionPolicyRef: "RETENTION-APPROVAL", rpo: "approved", rto: "approved" },
      populatedRehearsals: { scenarios, approvalRef: "DATA-OWNER-REVIEW" },
      deployment: { approvalRef: "RELEASE-APPROVAL" },
    },
  };
}

test("release gate fails closed when environment, backup, and approvals are absent", () => {
  const input = approvedInput();
  input.evidence = {};
  const result = evaluateReleaseGate(input);
  assert.equal(result.ready, false);
  assert.ok(result.blockers.some((x) => x.includes("environment identity")));
  assert.ok(result.blockers.some((x) => x.includes("backup")));
  assert.ok(result.blockers.some((x) => x.includes("deployment approval")));
});

test("release gate rejects an unapproved untracked migration and a pending destructive migration", () => {
  const input = approvedInput();
  input.repository.untracked = ["migration-0"];
  const pendingMigration = REQUIRED_POPULATED_SCENARIOS[0].migrationName;
  input.evidence.environment.pending = [pendingMigration];
  input.evidence.environment.applied = input.manifest.entries.filter((x) => x.name !== pendingMigration).map((x) => x.name);
  const result = evaluateReleaseGate(input);
  assert.equal(result.ready, false);
  assert.ok(result.blockers.some((x) => x.includes("untracked migration")));
  assert.ok(result.blockers.some((x) => x.includes("destructive migrations are pending")));
});

test("release gate accepts complete matching evidence without contacting PostgreSQL", () => {
  const result = evaluateReleaseGate(approvedInput());
  assert.deepEqual(result, { ready: true, blockers: [] });
});

test("release gate rejects checksum, schema-drift, migration-history, and backup gaps", () => {
  const input = approvedInput();
  input.repository.hashMismatches = ["migration-2"];
  input.evidence.schemaDrift.unresolved = ["SQL-owned partial index"];
  input.evidence.environment.failed = ["migration-3"];
  input.evidence.backup.restoreToSeparateTarget = false;
  const result = evaluateReleaseGate(input);
  assert.equal(result.ready, false);
  assert.ok(result.blockers.length >= 4);
});

test("release gate requires explicit passing scenario records and matching migration hashes", () => {
  const input = approvedInput();
  input.evidence.populatedRehearsals.scenarios[0].restoreVerified = false;
  input.evidence.populatedRehearsals.scenarios[1].migrationSqlSha256 = "f".repeat(64);
  input.evidence.populatedRehearsals.scenarios.pop();
  const result = evaluateReleaseGate(input);
  assert.equal(result.ready, false);
  assert.ok(result.blockers.some((x) => x.includes("scenario evidence missing")));
  assert.ok(result.blockers.some((x) => x.includes("scenario evidence invalid")));
});

test("release gate rejects duplicate and unknown scenario IDs", () => {
  const input = approvedInput();
  input.evidence.populatedRehearsals.scenarios.push({ ...input.evidence.populatedRehearsals.scenarios[0] });
  input.evidence.populatedRehearsals.scenarios.push({ ...input.evidence.populatedRehearsals.scenarios[0], scenarioId: "unreviewed-extra" });
  const result = evaluateReleaseGate(input);
  assert.equal(result.ready, false);
  assert.ok(result.blockers.some((x) => x.includes("scenario evidence invalid")));
});
