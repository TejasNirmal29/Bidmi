import { Pool } from "pg";
import { PostgresUpgradeExecutionJournalRepository } from "../src/modules/billing/services/upgrade-execution-journal.repository.mts";

const organizationId = process.argv[2];
const idempotencyKey = process.argv[3];
if (!organizationId || !idempotencyKey || !process.env.DATABASE_URL) throw new Error("Isolated restart probe requires scoped operation identity and DATABASE_URL");
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
try {
  const row = await new PostgresUpgradeExecutionJournalRepository(pool).getByIdempotency({ organizationId, idempotencyKey });
  if (!row) throw new Error("Persisted upgrade preparation was not found after process restart");
  process.stdout.write(JSON.stringify({ id: row.id, status: row.status, consentFingerprint: row.consentFingerprint }));
} finally {
  await pool.end();
}
