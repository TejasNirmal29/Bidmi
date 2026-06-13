import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerHomeRoutes = [
  {
    path: "/buyer/home",
    component: lazy(() => import("@views/Buyer/Home")),
    protected: true,
    role: Constants.Role.BUYER,
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerHomeRoutes;
