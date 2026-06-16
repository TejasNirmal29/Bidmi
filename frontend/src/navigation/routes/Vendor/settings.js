import { lazy } from "react";
import Constants from "@constants";
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

const vendorSettingsRoutes = [
  {
    path: "/vendor/settings",
    component: lazy(() => import("@views/Vendor/Settings")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
  },
];

export default vendorSettingsRoutes;
