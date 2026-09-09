import { z } from "zod";

export const PlatformLoginSchema = z.object({
  email: z.email("Invalid email address").trim().toLowerCase().min(1),
  password: z.string().min(1, "Password is required"),
});

export type PlatformLoginDto = z.infer<typeof PlatformLoginSchema>;
