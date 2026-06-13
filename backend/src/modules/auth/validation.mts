import { validate } from "@/lib/validator.mts";
import { BuyerLoginSchema } from "./dto/login.dto.mts";
import { VendorLoginSchema } from "./dto/vendor-login.dto.mts";
import { ForgotPasswordSchema } from "./dto/forgot-password.dto.mts";
import { ResetPasswordSchema } from "./dto/reset-password.dto.mts";
import { RefreshTokenSchema } from "./dto/refresh-token.dto.mts";
import { ChangePasswordSchema } from "./dto/change-password.dto.mts";

export const validateBuyerLogin = validate(BuyerLoginSchema);
export const validateVendorLogin = validate(VendorLoginSchema);
export const validateAdminLogin = validate(BuyerLoginSchema);
export const validateForgotPassword = validate(ForgotPasswordSchema);
export const validateResetPassword = validate(ResetPasswordSchema);
export const validateRefreshToken = validate(RefreshTokenSchema);
export const validateChangePassword = validate(ChangePasswordSchema);
