import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client.ts";
import pg from "pg";
import { withTenantScope } from "@/lib/tenantPrisma.mts";

// Ensure TIMESTAMP without time zone (OID 1114) is parsed as UTC, preventing OS timezone drift
pg.types.setTypeParser(1114, (str) => new Date(str.replace(" ", "T") + "Z"));


// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type DbHealthStatus =
  | {
      status: "healthy";
      latency: string;
      pool: { total: number; idle: number; waiting: number };
    }
  | { status: "unhealthy"; error: string };

// ─────────────────────────────────────────────────────────────────────────────
// Env validation
// Fail at module load — not at first query. If DATABASE_URL is missing,
// the process should never start.
// ─────────────────────────────────────────────────────────────────────────────

const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    "[prisma] DATABASE_URL is not set. Check your .env or Docker environment.",
  );
}

const env = process.env.NODE_ENV ?? "development";
// Guarded local administration commands must not emit query parameters (which
// can contain password hashes or identity-bound approval data) to local logs.
const isRuntimeSecureEnv = ["staging", "production", "phase14-local"].includes(env) ||
  process.env.BIDMI_LOCAL_TEST_SANDBOX_POLICY === "BIDMI_LOCAL_TEST_SANDBOX_V1_NOT_REAL_MONEY";

// ─────────────────────────────────────────────────────────────────────────────
// Connection pool
//
// One pg.Pool shared between the Prisma adapter and raw diagnostic queries.
// Centralising here means one place to tune, one place to drain on shutdown.
// ─────────────────────────────────────────────────────────────────────────────

const { Pool } = pg;

export const pool = new Pool({
  connectionString: databaseUrl,
  max: parseInt(process.env.DB_POOL_MAX ?? "10", 10),
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
  ssl:
    process.env.DB_SSL === "true"
      ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== "false" }
      : false,
});

// Surface idle-client errors instead of swallowing them silently.
pool.on("error", (err) => {
  console.error("[db] Unexpected pool error:", err);
});

// Enforce UTC timezone on every connection in the pool
pool.on("connect", (client) => {
  client.query("SET timezone = 'UTC'").catch(() => {});
});

// ─────────────────────────────────────────────────────────────────────────────
// Prisma client
// ─────────────────────────────────────────────────────────────────────────────

const adapter = new PrismaPg(pool as any);

const prismaBase = new PrismaClient({
  adapter,
  log: isRuntimeSecureEnv
    ? ["warn", "error"]
    : ["query", "info", "warn", "error"],
});

/** Unscoped client for ownership checks / platform jobs. Prefer `prisma` in request paths. */
export const prismaUnscoped = prismaBase;

export const prisma = withTenantScope(prismaBase, prismaBase);

// ─────────────────────────────────────────────────────────────────────────────
// Shutdown
//
// This module owns DB lifecycle — it exposes shutdownDb() and nothing else.
// Signal handling lives exclusively in app.mts.
// Do NOT register process.on() here: doing so causes double-execution races.
//
// Shutdown order matters:
//   1. prisma.$disconnect() — releases Prisma's hold on pool connections
//   2. pool.end()           — drains the underlying pg pool
//
// Swapping this order causes pool.end() to close connections Prisma still
// thinks it owns, which throws on return.
// ─────────────────────────────────────────────────────────────────────────────

let _isShuttingDown = false;

/**
 * Cleanly disconnects Prisma then drains the pg pool.
 *
 * Idempotent: safe to call more than once — subsequent calls are no-ops
 * with a warning log so double-calls are visible in production traces.
 *
 * Throws on failure so the caller (app.mts) can decide how to exit.
 */
export async function shutdownDb(): Promise<void> {
  if (_isShuttingDown) {
    console.warn("[db] shutdownDb() called more than once — ignoring.");
    return;
  }
  _isShuttingDown = true;

  try {
    console.log("[db] Disconnecting Prisma...");
    await prisma.$disconnect();

    console.log("[db] Draining pg pool...");
    await pool.end();

    console.log("[db] All connections closed.");
  } catch (err) {
    console.error("[db] Error during shutdown:", err);
    throw err;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Health check
//
// Returns a typed snapshot including pool stats and round-trip latency.
// Used by the /health endpoint. Never throws — always returns a status object.
// ─────────────────────────────────────────────────────────────────────────────

export async function getDbStatus(): Promise<DbHealthStatus> {
  const start = Date.now();

  try {
    await prisma.$executeRawUnsafe("SELECT 1");

    return {
      status: "healthy",
      latency: `${Date.now() - start}ms`,
      pool: {
        total: pool.totalCount,
        idle: pool.idleCount,
        waiting: pool.waitingCount,
      },
    };
  } catch (error) {
    console.error("[db] Health check failed:", error);
    return { status: "unhealthy", error: String(error) };
  }
}
