import https from "@services/https";

class Services {
  static startCustomerRegistration(payload) {
    return https.post("/auth/customer-registration", payload);
  }

  static resendCustomerRegistration(payload) {
    return https.post("/auth/customer-registration/resend", payload);
  }

  static verifyCustomerRegistration(payload) {
    return https.post("/auth/customer-registration/verify", payload);
  }

  static buyerLogin(payload) {
    return https.post("/auth/buyer/login", payload);
  }

  static vendorLogin(payload) {
    return https.post("/auth/vendor/login", payload);
  }

  static platformLogin(payload) {
    return https.post("/auth/platform/login", payload);
  }

  static forgotPassword(payload) {
    return https.post("/auth/forgot-password", payload);
  }

  static resetPassword(payload) {
    return https.post("/auth/reset-password", payload);
  }

  static refreshToken(payload) {
    return https.post("/auth/refresh-token", payload);
  }

  static changePassword(payload) {
    return https.post("/auth/change-password", payload);
  }

  static verifyMfaLogin(payload) {
    return https.post("/auth/mfa/verify", payload);
  }

  static initMfaSetup(payload = {}) {
    if (payload.mfaToken) {
      return https.post("/auth/mfa/setup/init", payload);
    }
    return https.post("/auth/mfa/setup/init-session", payload);
  }

  static confirmMfaSetup(payload) {
    if (payload.mfaToken) {
      return https.post("/auth/mfa/setup/confirm", payload);
    }
    return https.post("/auth/mfa/setup/confirm-session", payload);
  }

  static getMfaStatus() {
    return https.get("/auth/mfa/status");
  }

  static disableMfa(payload) {
    return https.post("/auth/mfa/disable", payload);
  }

  static regenerateMfaBackupCodes(payload) {
    return https.post("/auth/mfa/backup-codes/regenerate", payload);
  }

  static getMfaPolicy() {
    return https.get("/auth/mfa/policy");
  }

  static updateMfaPolicy(payload) {
    return https.patch("/auth/mfa/policy", payload);
  }
}

export default Services;
