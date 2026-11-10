import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerBillingRoutes = [
  {
    path: "/buyer/billing",
    component: lazy(() => import("@views/Buyer/Billing")),
    protected: true,
    role: Constants.Role.BUYER,
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerBillingRoutes;
