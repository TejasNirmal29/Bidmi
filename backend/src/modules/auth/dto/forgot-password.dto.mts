import { z } from "zod";

export const ForgotPasswordSchema = z.object({
  email: z
    .email("Invalid email address")
    .trim()
    .toLowerCase()
    .min(1, "Email is required"),
  orgSlug: z.string().trim().toLowerCase().min(2).max(60).optional(),
  actorType: z.enum(["BUYER", "VENDOR"]).optional(),
});

export type ForgotPasswordDto = z.infer<typeof ForgotPasswordSchema>;
