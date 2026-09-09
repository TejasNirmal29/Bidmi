import { lazy } from "react";
import Constants from "@constants";
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

const vendorReportRoutes = [
  {
    path: "/vendor/reports",
    component: lazy(() => import("@views/Vendor/Reports")),
    protected: true,
    role: Constants.Role.VENDOR,
    featureKey: "advancedAnalytics",
    loginPath: VENDOR_LOGIN_PATH,
  },
];

export default vendorReportRoutes;
