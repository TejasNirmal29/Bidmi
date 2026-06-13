import { z } from "zod";

export const ForgotPasswordSchema = z.object({
  email: z
   .email("Invalid email address")
    .trim()
    .toLowerCase()
    .min(1, "Email is required"),
   

  actorType: z.enum(["BUYER", "VENDOR"], {
    error: "actorType must be BUYER or VENDOR",
  }),
});

export type ForgotPasswordDto = z.infer<typeof ForgotPasswordSchema>;
