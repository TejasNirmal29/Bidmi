function toScaledInteger(value, decimals) {
  const raw = String(value ?? "0").trim();
  if (!/^\d+(?:\.\d+)?$/.test(raw)) return null;
  const [whole, fraction = ""] = raw.split(".");
  const kept = fraction.slice(0, decimals).padEnd(decimals, "0");
  const nextDigit = fraction[decimals] ? Number(fraction[decimals]) : 0;
  let result = BigInt(whole) * (10n ** BigInt(decimals)) + BigInt(kept || "0");
  if (nextDigit >= 5) result += 1n;
  return result;
}

export function calculateInrLineTotal(unitPrice, quantity) {
  const pricePaise = toScaledInteger(unitPrice, 2);
  const quantityMilli = toScaledInteger(quantity, 3);
  if (pricePaise === null || quantityMilli === null) return null;
  return (pricePaise * quantityMilli + 500n) / 1000n;
}

export function formatInrPaise(value) {
  const paise = typeof value === "bigint" ? value : BigInt(value ?? 0);
  const major = paise / 100n;
  const minor = String(paise % 100n).padStart(2, "0");
  return `${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(major)}.${minor}`;
}

export function formatInrAmount(value) {
  const paise = toScaledInteger(value, 2);
  return paise === null ? "—" : formatInrPaise(paise);
}
