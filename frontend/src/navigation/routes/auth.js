import { lazy } from "react";

const authRoutes = [
  {
    path: "/auth/buyer-register",
    component: lazy(() => import("@views/Auth/BuyerRegister")),
    protected: false,
  },
  {
    path: "/auth/verify-email",
    component: lazy(() => import("@views/Auth/VerifyEmail")),
    protected: false,
  },
  {
    path: "/auth/buyer-login",
    component: lazy(() => import("@views/Auth/BuyerLogin")),
    protected: false,
  },

  // Tenant-scoped variant: the org slug comes from the URL instead of a field.
  {
    path: "/auth/buyer-login/:orgSlug",
    component: lazy(() => import("@views/Auth/BuyerLogin")),
    protected: false,
  },

  {
    path: "/auth/vendor-login",
    component: lazy(() => import("@views/Auth/VendorLogin")),
    protected: false,
  },

  {
    path: "/auth/vendor-login/:orgSlug",
    component: lazy(() => import("@views/Auth/VendorLogin")),
    protected: false,
  },

  {
    path: "/auth/platform",
    component: lazy(() => import("@views/Auth/PlatformLogin")),
    protected: false,
  },

  {
    path: "/auth/platform-mfa",
    component: lazy(() => import("@views/Auth/PlatformMfa")),
    protected: false,
  },

  {
    path: "/auth/forgot-password",
    component: lazy(() => import("@views/Auth/ForgotPassword")),
    protected: false,
  },

  {
    path: "/auth/forgot-password/:orgSlug",
    component: lazy(() => import("@views/Auth/ForgotPassword")),
    protected: false,
  },

  {
    path: "/auth/reset-password",
    component: lazy(() => import("@views/Auth/ResetPassword")),
    protected: false,
  },

  {
    path: "/auth/buyer-mfa",
    component: lazy(() => import("@views/Auth/BuyerMfa")),
    protected: false,
  },

  {
    path: "/auth/vendor-mfa",
    component: lazy(() => import("@views/Auth/VendorMfa")),
    protected: false,
  },

  {
    path: "/auth/logout",
    component: lazy(() => import("@views/Auth/Logout")),
    protected: true,
    loginPath: "/auth/buyer-login",
  },
];

export default authRoutes;
