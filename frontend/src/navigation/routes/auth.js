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

  // {
  //   path: "/auth/reset-password",
  //   component: lazy(() => import("@views/Auth/ResetPassword")),
  //   protected: false,
  // },

  // {
  //   path: "/auth/change-password",
  //   component: lazy(() => import("@views/Auth/ChangePassword")),
  //   protected: true,
  // },

  {
    path: "/auth/logout",
    component: lazy(() => import("@views/Auth/Logout")),
    protected: true,
    loginPath: "/auth/buyer-login",
  },
];

export default authRoutes;
