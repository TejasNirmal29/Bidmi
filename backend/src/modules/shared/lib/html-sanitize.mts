const MAX_RICH_TEXT = 20_000;

/** Strip scripts/handlers from buyer-authored RFQ terms HTML. */
export function sanitizeRichText(
  value: string | null | undefined,
  max = MAX_RICH_TEXT,
): string | undefined {
  if (value == null) return undefined;
  const trimmed = String(value).trim();
  if (!trimmed) return undefined;

  const cleaned = trimmed
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");

  return cleaned.slice(0, max);
}
