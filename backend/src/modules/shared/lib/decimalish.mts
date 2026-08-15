/**
 * Prisma Decimal / JSON numeric columns before Number().
 * Prefer this over `unknown` when the runtime value is always numeric-like.
 */
export type Decimalish =
  | number
  | string
  | bigint
  | { toString(): string }
  | null
  | undefined;
