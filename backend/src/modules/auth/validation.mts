import { validate } from "@/lib/validator.mts";
import { ResendCustomerRegistrationSchema, StartCustomerRegistrationSchema, VerifyCustomerRegistrationSchema } from "./customer-registration.mts";
import { BuyerLoginSchema } from "./dto/login.dto.mts";
import { VendorLoginSchema } from "./dto/vendor-login.dto.mts";
import { PlatformLoginSchema } from "./dto/platform-login.dto.mts";
import { ForgotPasswordSchema } from "./dto/forgot-password.dto.mts";
import { ResetPasswordSchema } from "./dto/reset-password.dto.mts";
import { RefreshTokenSchema } from "./dto/refresh-token.dto.mts";
import { ChangePasswordSchema } from "./dto/change-password.dto.mts";
import { UpdateBuyerPermissionSchema } from "./dto/buyer-team.dto.mts";
import { CreateBuyerTeamMemberSchema } from "./dto/buyer-team.dto.mts";
import { UpdateBuyerTeamMemberSchema } from "./dto/buyer-team.dto.mts";
import {
  MfaVerifySchema,
  MfaInitPublicSchema,
  MfaSetupConfirmSchema,
  MfaDisableSchema,
  MfaRegenerateBackupCodesSchema,
  MfaPolicyUpdateSchema,
} from "./dto/mfa.dto.mts";

export const validateBuyerLogin = validate(BuyerLoginSchema);
export const validateVendorLogin = validate(VendorLoginSchema);
export const validatePlatformLogin = validate(PlatformLoginSchema);
export const validateAdminLogin = validate(BuyerLoginSchema);
export const validateForgotPassword = validate(ForgotPasswordSchema);
export const validateResetPassword = validate(ResetPasswordSchema);
export const validateRefreshToken = validate(RefreshTokenSchema);
export const validateChangePassword = validate(ChangePasswordSchema);
export const validateUpdateBuyerPermission = validate(
  UpdateBuyerPermissionSchema,
);
export const validateCreateBuyerTeamMember = validate(
  CreateBuyerTeamMemberSchema,
);
export const validateUpdateBuyerTeamMember = validate(
  UpdateBuyerTeamMemberSchema,
);
export const validateMfaVerify = validate(MfaVerifySchema);
export const validateMfaInitPublic = validate(MfaInitPublicSchema);
export const validateMfaSetupConfirm = validate(MfaSetupConfirmSchema);
export const validateMfaDisable = validate(MfaDisableSchema);
export const validateMfaRegenerateBackupCodes = validate(
  MfaRegenerateBackupCodesSchema,
);
export const validateMfaPolicyUpdate = validate(MfaPolicyUpdateSchema);
export const validateStartCustomerRegistration = validate(StartCustomerRegistrationSchema);
export const validateVerifyCustomerRegistration = validate(VerifyCustomerRegistrationSchema);
export const validateResendCustomerRegistration = validate(
  ResendCustomerRegistrationSchema,
);
