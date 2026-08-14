import { lazy } from "react";
import Constants from "@constants";
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

const vendorHelpRoutes = [
  {
    path: "/vendor/help",
    component: lazy(() => import("@views/Vendor/Help")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
  },
];

export default vendorHelpRoutes;
