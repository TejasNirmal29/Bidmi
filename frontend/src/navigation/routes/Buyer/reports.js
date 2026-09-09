import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerReportRoutes = [
  {
    path: "/buyer/reports",
    component: lazy(() => import("@views/Buyer/Reports")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "advancedAnalytics",
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerReportRoutes;
