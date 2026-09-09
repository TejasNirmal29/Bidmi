import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerTeamRoutes = [
  {
    path: "/buyer/team/create",
    component: lazy(() => import("@views/Buyer/TeamForm")),
    protected: true,
    role: Constants.Role.BUYER,
    permissions: ["PROCUREMENT_ADMIN"],
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/team/:id/edit",
    component: lazy(() => import("@views/Buyer/TeamForm")),
    protected: true,
    role: Constants.Role.BUYER,
    permissions: ["PROCUREMENT_ADMIN"],
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/team/:id",
    component: lazy(() => import("@views/Buyer/TeamDetail")),
    protected: true,
    role: Constants.Role.BUYER,
    permissions: ["PROCUREMENT_ADMIN"],
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/team",
    component: lazy(() => import("@views/Buyer/TeamManagement")),
    protected: true,
    role: Constants.Role.BUYER,
    permissions: ["PROCUREMENT_ADMIN"],
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerTeamRoutes;
