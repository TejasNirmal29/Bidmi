export function isRetryableTransactionConflict(error: unknown): boolean {
  const pending: unknown[] = [error];
  const visited = new Set<object>();
  while (pending.length) {
    const current = pending.pop();
    if (!current || typeof current !== "object" || visited.has(current)) continue;
    visited.add(current);
    const value = current as { code?: unknown; message?: unknown; meta?: unknown; cause?: unknown };
    const code = typeof value.code === "string" ? value.code : "";
    const message = typeof value.message === "string" ? value.message : "";
    if (code === "P2034" || code === "40P01" || code === "40001" || /Code:\s*`?(?:40P01|40001)`?/i.test(message)) return true;
    if (value.meta && typeof value.meta === "object") pending.push(value.meta);
    if (value.cause && typeof value.cause === "object") pending.push(value.cause);
  }
  return false;
}

/**
 * Retry only PostgreSQL deadlock/serialization aborts, whose transaction has
 * been rolled back; never retry a business conflict or provider mutation.
 */
export async function withPlanChangeTransactionRetry<T>(work: () => Promise<T>): Promise<T> {
  const maxAttempts = 3;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error) {
      if (attempt >= maxAttempts || !isRetryableTransactionConflict(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 15 * attempt + Math.floor(Math.random() * 16)));
    }
  }
}
