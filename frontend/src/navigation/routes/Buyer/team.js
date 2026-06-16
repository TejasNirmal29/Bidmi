import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerTeamRoutes = [
  {
    path: "/buyer/team",
    component: lazy(() => import("@views/Buyer/TeamManagement")),
    protected: true,
    role: Constants.Role.BUYER,
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerTeamRoutes;
