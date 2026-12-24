import { z } from "zod";

export const VendorLoginSchema = z.object({
  email: z
    .email("Invalid email address")
    .trim()
    .toLowerCase()
    .min(1, "Email is required"),
  password: z.string().min(1, "Password is required"),
  organizationId: z.string().uuid().optional(),
});

export type VendorLoginDto = z.infer<typeof VendorLoginSchema>;
