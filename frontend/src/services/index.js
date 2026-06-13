import https from "@services/https";

class Services {
  static buyerLogin(payload) {
    return https.post("/auth/buyer/login", payload);
  }

  static vendorLogin(payload) {
    return https.post("/auth/vendor/login", payload);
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
}

export default Services;