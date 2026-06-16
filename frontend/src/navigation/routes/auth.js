import { lazy } from "react";

const authRoutes = [
  {
    path: "/auth/buyer-login",
    component: lazy(() => import("@views/Auth/BuyerLogin")),
    protected: false,
  },

  {
    path: "/auth/vendor-login",
    component: lazy(() => import("@views/Auth/VendorLogin")),
    protected: false,
  },

  {
    path: "/auth/forgot-password",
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
