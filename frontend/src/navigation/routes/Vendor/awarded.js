import { lazy } from "react";
import Constants from "@constants";
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

const vendorAwardedRoutes = [
  {
    path: "/vendor/awarded",
    component: lazy(() => import("@views/Vendor/Awarded")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
    featureKey: "rfq",
  },
];

export default vendorAwardedRoutes;
