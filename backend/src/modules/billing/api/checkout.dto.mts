import { z } from "zod";

/** Browser chooses a catalog code and interval only; server resolves all commercial identifiers. */
export const CoreCheckoutDto = z.object({
  planCode: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9_-]+$/),
  interval: z.enum(["MONTH", "YEAR"]),
}).strict();

export type CoreCheckoutDtoType = z.infer<typeof CoreCheckoutDto>;
