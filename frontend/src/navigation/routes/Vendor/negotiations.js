import { lazy } from "react";
import Constants from "@constants";
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

const vendorNegotiationRoutes = [
  {
    path: "/vendor/negotiations",
    component: lazy(() => import("@views/Vendor/Negotiations")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
    featureKey: "negotiations",
  },
];

export default vendorNegotiationRoutes;
