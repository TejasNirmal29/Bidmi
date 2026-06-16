import { lazy } from "react";
import Constants from "@constants";
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

const vendorProfileRoutes = [
  {
    path: "/vendor/profile",
    component: lazy(() => import("@views/Vendor/Profile")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
  },
  {
    path: "/vendor/settings",
    component: lazy(() => import("@views/Vendor/Settings")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
  },
];

export default vendorProfileRoutes;
