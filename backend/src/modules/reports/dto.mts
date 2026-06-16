import { z } from "zod";

export const ReportQueryDto = z
  .object({
    fromDate: z.coerce.date().optional(),
    toDate: z.coerce.date().optional(),
  })
  .transform((r) => ({ ...r }));
export type ReportQueryDtoType = z.infer<typeof ReportQueryDto>;
