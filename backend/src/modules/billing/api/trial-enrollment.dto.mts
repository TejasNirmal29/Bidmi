import { z } from "zod";

export const TrialEnrollmentDto = z.object({
  planCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]{1,39}$/),
  interval: z.enum(["MONTH", "YEAR"]),
}).strict();

export type TrialEnrollmentDtoType = z.infer<typeof TrialEnrollmentDto>;
