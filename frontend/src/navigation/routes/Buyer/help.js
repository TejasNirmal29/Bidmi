import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerHelpRoutes = [
  {
    path: "/buyer/help",
    component: lazy(() => import("@views/Buyer/Help")),
    protected: true,
    role: Constants.Role.BUYER,
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerHelpRoutes;
