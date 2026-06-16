import { z } from "zod";

export const MfaInitPublicSchema = z.object({
  mfaToken: z.string().min(1),
});

export const MfaVerifySchema = z.object({
  mfaToken: z.string().min(1),
  code: z.string().min(1),
  useBackupCode: z.boolean().optional(),
});

export const MfaSetupConfirmSchema = z.object({
  mfaToken: z.string().optional(),
  code: z.string().min(6).max(10),
});

export const MfaDisableSchema = z.object({
  password: z.string().min(1),
  code: z.string().min(6).max(10),
});

export const MfaRegenerateBackupCodesSchema = z.object({
  password: z.string().min(1),
  code: z.string().min(6).max(10),
});

export const MfaPolicyUpdateSchema = z.object({
  requireMfaBuyers: z.boolean(),
  requireMfaVendors: z.boolean(),
});

export type MfaVerifyDto = z.infer<typeof MfaVerifySchema>;
export type MfaSetupConfirmDto = z.infer<typeof MfaSetupConfirmSchema>;
export type MfaDisableDto = z.infer<typeof MfaDisableSchema>;
export type MfaRegenerateBackupCodesDto = z.infer<
  typeof MfaRegenerateBackupCodesSchema
>;
export type MfaPolicyUpdateDto = z.infer<typeof MfaPolicyUpdateSchema>;
