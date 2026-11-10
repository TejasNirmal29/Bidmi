import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateReleaseGate, KNOWN_DESTRUCTIVE_MIGRATIONS } from "./release-gate-policy.mjs";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(testDir, "..");
const repoDir = path.resolve(backendDir, "..");
const migrationsDir = path.join(backendDir, "prisma", "migrations");
const manifestPath = path.join(repoDir, "docs", "billing", "PHASE12_RELEASE_SOURCE_MANIFEST.md");
const evidencePath = process.argv[2];
if (!evidencePath) {
  console.error("Usage: node test/release-gate.mjs <operator-approved-environment-evidence.json>");
  process.exit(2);
}

const manifestText = await readFile(manifestPath, "utf8");
const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoDir, encoding: "utf8" }).trim();
const entries = [...manifestText.matchAll(/^\| `([^`]+)` \| ([^|]+) \| `([a-f0-9]{64})` \|$/gm)].map((match) => ({ name: match[1], gitState: match[2].trim(), sha256: match[3] }));
const manifest = { entries, revision, sha256: createHash("sha256").update(manifestText).digest("hex") };
const actualNames = (await readdir(migrationsDir, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
const listedNames = entries.map((entry) => entry.name).sort();
const missing = listedNames.filter((name) => !actualNames.includes(name));
const unlisted = actualNames.filter((name) => !listedNames.includes(name));
const hashMismatches = [];
for (const entry of entries) {
  if (!actualNames.includes(entry.name)) continue;
  const sql = await readFile(path.join(migrationsDir, entry.name, "migration.sql"));
  if (createHash("sha256").update(sql).digest("hex") !== entry.sha256) hashMismatches.push(entry.name);
}
const trackedPaths = new Set(execFileSync("git", ["ls-files", "--", "backend/prisma/migrations"], { cwd: repoDir, encoding: "utf8" }).split(/\r?\n/).filter(Boolean));
const untracked = actualNames.filter((name) => !trackedPaths.has(`backend/prisma/migrations/${name}/migration.sql`));
const modifiedTracked = [
  ...execFileSync("git", ["diff", "--name-only", "--", "backend/prisma/migrations"], { cwd: repoDir, encoding: "utf8" }).split(/\r?\n/).filter((x) => x.endsWith("/migration.sql")),
  ...execFileSync("git", ["diff", "--cached", "--name-only", "--", "backend/prisma/migrations"], { cwd: repoDir, encoding: "utf8" }).split(/\r?\n/).filter((x) => x.endsWith("/migration.sql")),
];
const reviewedDestructive = new Set(KNOWN_DESTRUCTIVE_MIGRATIONS);
const unreviewedDestructive = [];
for (const name of actualNames) {
  const sql = (await readFile(path.join(migrationsDir, name, "migration.sql"), "utf8")).replace(/--[^\r\n]*/g, "");
  if (/\b(?:DROP\s+(?:TABLE|COLUMN|TYPE)|TRUNCATE\b|DELETE\s+FROM\b|ALTER\s+TABLE\b[^;]*?\bALTER\s+COLUMN\b[^;]*?\bTYPE\b|UPDATE\s+(?:"?\w+"?)\s+(?:AS\s+\w+\s+)?SET\b)/i.test(sql) && !reviewedDestructive.has(name)) unreviewedDestructive.push(name);
}
const evidence = JSON.parse(await readFile(path.resolve(evidencePath), "utf8"));
const result = evaluateReleaseGate({ manifest, repository: { missing: [...missing, ...unlisted], hashMismatches, modifiedTracked, untracked, unreviewedDestructive }, evidence });
console.log(JSON.stringify({ ready: result.ready, migrationCount: entries.length, blockers: result.blockers }, null, 2));
process.exitCode = result.ready ? 0 : 1;
