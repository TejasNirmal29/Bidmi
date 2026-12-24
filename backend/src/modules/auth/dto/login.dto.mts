import { z } from "zod";

export const BuyerLoginSchema = z.object({
  email: z
   .email("Invalid email address")
    .trim()
    .toLowerCase()
    .min(1, "Email is required")
    ,

  password: z
    .string()
    .min(1, "Password is required"),
  organizationId: z.string().uuid().optional(),
});

export type BuyerLoginDto = z.infer<typeof BuyerLoginSchema>;