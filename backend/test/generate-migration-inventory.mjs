import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(testDir, "../prisma/migrations");
const output = path.resolve(testDir, "../../docs/billing/PHASE11_MIGRATION_INVENTORY.md");
const dirs = (await readdir(migrationsDir, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
const destructive = /\b(?:DROP\s+(?:TABLE|COLUMN|TYPE)|TRUNCATE\b|DELETE\s+FROM\b|ALTER\s+TABLE\b[^;]*?\bALTER\s+COLUMN\b[^;]*?\bTYPE\b)/i;
const stripComments = (sql) => sql.replace(/--[^\r\n]*/g, "");
const q = (value) => `\`${String(value).replaceAll("`", "\\`")}\``;
const rows = [];

for (let i = 0; i < dirs.length; i += 1) {
  const name = dirs[i];
  const raw = await readFile(path.join(migrationsDir, name, "migration.sql"), "utf8");
  const sql = stripComments(raw);
  const tables = new Set();
  for (const match of sql.matchAll(/\b(?:CREATE|ALTER|DROP)\s+TABLE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?"([^"]+)"/gi)) tables.add(match[1]);
  for (const match of sql.matchAll(/^[ \t]*(?:INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?([\w]+)"?/gim)) tables.add(match[1]);
  for (const match of sql.matchAll(/\bON\s+"([^"]+)"\s*\(/gi)) tables.add(match[1]);

  const columns = new Set();
  for (const match of sql.matchAll(/CREATE\s+TABLE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?"([^"]+)"\s*\(([\s\S]*?)\);/gi)) {
    const names = [...match[2].matchAll(/^\s*"([^"]+)"\s+[\w"]+/gm)].map((entry) => entry[1]);
    columns.add(`create ${match[1]} (${names.join(", ") || "columns"})`);
  }
  for (const tableChange of sql.matchAll(/ALTER\s+TABLE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?"([^"]+)"([\s\S]*?);/gi)) {
    for (const match of tableChange[2].matchAll(/\b(ADD|DROP)\s+COLUMN\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?"([^"]+)"/gi)) columns.add(`${match[1].toLowerCase()} ${tableChange[1]}.${match[2]}`);
    for (const match of tableChange[2].matchAll(/\bALTER\s+COLUMN\s+"([^"]+)"/gi)) columns.add(`alter ${tableChange[1]}.${match[1]}`);
  }
  for (const match of sql.matchAll(/\b(?:RENAME\s+COLUMN)\s+"([^"]+)"\s+TO\s+"([^"]+)"/gi)) columns.add(`rename ${match[1]} → ${match[2]}`);

  const enums = new Set();
  for (const match of sql.matchAll(/CREATE\s+TYPE\s+"([^"]+)"\s+AS\s+ENUM\s*\(([^)]*)\)/gi)) enums.add(`create ${match[1]} [${match[2].replace(/\s+/g, " ").trim()}]`);
  for (const match of sql.matchAll(/ALTER\s+TYPE\s+"([^"]+)"\s+ADD\s+VALUE(?:\s+IF\s+NOT\s+EXISTS)?\s+'([^']+)'/gi)) enums.add(`${match[1]} +${match[2]}`);

  const indexes = new Set();
  for (const match of sql.matchAll(/CREATE\s+(?:UNIQUE\s+)?INDEX(?:\s+IF\s+NOT\s+EXISTS)?\s+"([^"]+)"\s+ON\s+"([^"]+)"/gi)) indexes.add(`+${match[1]} on ${match[2]}`);
  for (const match of sql.matchAll(/DROP\s+INDEX(?:\s+IF\s+EXISTS)?\s+"([^"]+)"/gi)) indexes.add(`-${match[1]}`);

  const constraints = new Set();
  for (const match of sql.matchAll(/\b(ADD|DROP)\s+CONSTRAINT(?:\s+IF\s+EXISTS)?\s+"([^"]+)"/gi)) constraints.add(`${match[1] === "ADD" ? "+" : "-"}${match[2]}`);
  for (const match of sql.matchAll(/ADD\s+CONSTRAINT\s+"([^"]+)"/gi)) constraints.add(`+${match[1]}`);

  const dml = [];
  for (const match of sql.matchAll(/^[ \t]*(INSERT\s+INTO|UPDATE|DELETE\s+FROM)\s+"?([\w]+)"?/gim)) dml.push(`${match[1].replace(/\s+/g, " ")} ${match[2]}`);
  const drops = sql.split(/\r?\n/).map((line) => line.trim()).filter((line) => /\b(?:DROP\s+(?:TABLE|COLUMN|TYPE|INDEX)|TRUNCATE\b|DELETE\s+FROM\b)/i.test(line));
  const transformsData = /\b(?:DELETE\s+FROM|UPDATE\s+(?:"?\w+"?)\s+(?:AS\s+\w+\s+)?SET|TRUNCATE\b)/i.test(sql);
  const removesDataShape = destructive.test(sql);
  const risk = transformsData || removesDataShape ? "DATA TRANSFORM / LOSS REVIEW" : (constraints.size || indexes.size ? "STRUCTURAL CHANGE; inspect replacement semantics" : "ADDITIVE / no destructive SQL detected");
  const rollback = transformsData || removesDataShape ? "No down migration; prior values/data cannot be reconstructed automatically. Restore only from a separately verified backup, or remediate forward." : "No down migration supplied; restore from a verified backup or use a reviewed forward fix if recovery is needed.";
  const escapeCell = (items) => items.size ? [...items].map(q).join(", ") : "—";
  const prev = i === 0 ? "none (baseline)" : q(dirs[i - 1]);
  rows.push(`| ${q(name)} | ${escapeCell(new Set([name.replace(/^\d+_/, "").replaceAll("_", " ")]))} | ${escapeCell(tables)} | ${escapeCell(columns)} | ${escapeCell(enums)} | ${escapeCell(indexes)} | ${escapeCell(constraints)} | ${dml.length ? dml.map(q).join(", ") : "—"} | ${drops.length ? drops.map((line) => q(line.replace(/\s+/g, " ").slice(0, 180))).join("; ") : "—"} | ${risk}; depends on ${prev} and named prior schema objects | ${rollback} |`);
}

const content = `# Phase 11 Migration Inventory\n\n## Scope and method\n\nStatic inventory of all ${dirs.length} migration directories in the current working tree, in Prisma's lexical directory order. The checked-in provider lock is PostgreSQL. Fields below are extracted from the SQL with migration names used as purpose labels; the SQL file remains authoritative for full predicates, conditional branches, DDL details and object definitions. For every migration, dependency means the immediately preceding migration in the ordered chain plus any table/enum/index/constraint objects referenced in its SQL. No down-migration scripts exist in this migration set.\n\nThe inventory describes the current dirty working tree only. It does not establish which migrations, names or checksums exist in any shared environment. The shared migration ledger is **UNKNOWN**. Fresh Prisma application and schema comparison were performed only on a disposable local cluster.\n\n## Chronological inventory\n\n| Migration | Purpose label | Tables affected | Columns created/changed | Enum changes | Index changes | Constraint / FK changes | Data transformations | Destructive SQL / structural drops | Risk and dependency | Rollback limitations |\n|---|---|---|---|---|---|---|---|---|---|---|\n${rows.join("\n")}\n\n## Review notes\n\n- The main data-loss operations include removal of notifications, quotation delivery-days, platform configuration, legacy weighted/bid-round and clarification data, and Procurement callback/outbox records. Conditional deletes and nulling/backfill updates can also remove or transform rows without dropping an object.\n- Index and FK drops are classified separately from table/column deletion. Some are replaced with new definitions; their locks, uniqueness semantics and delete behavior still need workload-specific review.\n- Prisma migration application is ordered by directory name. Three migrations share the 20260614180000 timestamp prefix; lexical names provide deterministic order in the current checkout. Renaming any historical directory could alter ordering and is prohibited without migration-ledger review.\n- Static inventory does not replace representative populated-data rehearsals for destructive or data-transforming operations. The Procurement rehearsal is in [PHASE11_POPULATED_DATA_REHEARSAL.md](./PHASE11_POPULATED_DATA_REHEARSAL.md).\n`;

await writeFile(output, content, "utf8");
console.log(`Wrote ${dirs.length} migration entries to ${output}`);
