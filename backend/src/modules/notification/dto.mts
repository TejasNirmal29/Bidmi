import { z } from "zod";

export const NotificationListQueryDto = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    unreadOnly: z
      .enum(["true", "false"])
      .optional()
      .transform((v) => v === "true"),
  })
  .transform((r) => ({ ...r }));

export type NotificationListQueryDtoType = z.infer<
  typeof NotificationListQueryDto
>;

export const NotificationIdParamDto = z.object({
  id: z.uuid("Invalid notification id"),
});

export type NotificationIdParamDtoType = z.infer<typeof NotificationIdParamDto>;
