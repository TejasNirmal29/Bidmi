type LogMeta = Record<string, unknown>;

function formatMeta(meta?: LogMeta): string {
  if (!meta || !Object.keys(meta).length) return "";
  return ` ${JSON.stringify(meta)}`;
}

export const realtimeLogger = {
  info(message: string, meta?: LogMeta): void {
    console.log(`[realtime] ${message}${formatMeta(meta)}`);
  },
  warn(message: string, meta?: LogMeta): void {
    console.warn(`[realtime] ${message}${formatMeta(meta)}`);
  },
  error(message: string, meta?: LogMeta): void {
    console.error(`[realtime] ${message}${formatMeta(meta)}`);
  },
};
