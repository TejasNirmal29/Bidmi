import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerSettingsRoutes = [
  {
    path: "/buyer/settings",
    component: lazy(() => import("@views/Buyer/Settings")),
    protected: true,
    role: Constants.Role.BUYER,
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerSettingsRoutes;
