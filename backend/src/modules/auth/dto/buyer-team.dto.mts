import { z } from "zod";

export const UpdateBuyerPermissionSchema = z.object({
  buyerPermission: z.enum(["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"], {
    error:
      "buyerPermission must be PROCUREMENT_ADMIN or PROCUREMENT_STAFF",
  }),
});

export type UpdateBuyerPermissionDto = z.infer<
  typeof UpdateBuyerPermissionSchema
>;

export const UpdateBuyerTeamMemberSchema = z
  .object({
    name: z.string().min(1).max(120).trim().optional(),
    department: z.string().trim().max(120).optional(),
    buyerPermission: z
      .enum(["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"], {
        error:
          "buyerPermission must be PROCUREMENT_ADMIN or PROCUREMENT_STAFF",
      })
      .optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.department !== undefined ||
      data.buyerPermission !== undefined,
    { message: "Provide at least one field to update" },
  );

export type UpdateBuyerTeamMemberDto = z.infer<
  typeof UpdateBuyerTeamMemberSchema
>;

export const CreateBuyerTeamMemberSchema = z.object({
  name: z.string().min(1).max(120).trim(),
  email: z.string().email().max(200).trim(),
  buyerPermission: z.enum(["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"], {
    error:
      "buyerPermission must be PROCUREMENT_ADMIN or PROCUREMENT_STAFF",
  }),
  department: z.string().trim().max(120).optional(),
});

export type CreateBuyerTeamMemberDto = z.infer<
  typeof CreateBuyerTeamMemberSchema
>;
