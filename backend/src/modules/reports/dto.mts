import { z } from "zod";

export const ReportQueryDto = z
  .object({
    fromDate: z.coerce.date().optional(),
    toDate: z.coerce.date().optional(),
  })
  .refine(
    (range) => !range.fromDate || !range.toDate || range.fromDate <= range.toDate,
    { message: "fromDate must be earlier than or equal to toDate", path: ["fromDate"] },
  )
  .transform((r) => ({ ...r }));
export type ReportQueryDtoType = z.infer<typeof ReportQueryDto>;
