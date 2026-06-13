// src/utils/generateEntityNo.mts

import { Prisma } from "@prisma/client.ts";

function todayPrefix(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yyyy}${mm}${dd}`;
}

// ── Ticket number ─────────────────────────────────────────────────────────────

export async function generateTicketNo(
  tx: Prisma.TransactionClient,
): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1001)`;

  const today = todayPrefix(); // e.g. "20250416"

  const result = await tx.$queryRaw<[{ next_val: bigint }]>`
    SELECT COALESCE(MAX(
      CAST(REGEXP_REPLACE("ticketNo", '^TKT-\\d{8}-(\\d+)$', '\\1') AS BIGINT)
    ), 0) + 1 AS next_val
    FROM tickets
    WHERE "ticketNo" ~ ${`^TKT-${today}-\\d+$`}
  `;

  const seq = Number(result[0].next_val);
  return `TKT-${today}-${String(seq).padStart(3, "0")}`;
}


