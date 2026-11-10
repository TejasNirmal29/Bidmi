import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

export default [
  {
    path: "/buyer/iravya-procurement/requests/:id/edit",
    component: lazy(() => import("@views/Buyer/IravyaProcurement/EditRequest")),
    protected: true,
    role: Constants.Role.BUYER,
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/iravya-procurement/requests/:id",
    component: lazy(() => import("@views/Buyer/IravyaProcurement/ViewRequest")),
    protected: true,
    role: Constants.Role.BUYER,
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/iravya-procurement/create",
    component: lazy(() => import("@views/Buyer/IravyaProcurement/CreateRequest")),
    protected: true,
    role: Constants.Role.BUYER,
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/iravya-procurement",
    component: lazy(() => import("@views/Buyer/IravyaProcurement")),
    protected: true,
    role: Constants.Role.BUYER,
    loginPath: BUYER_LOGIN_PATH,
  },
];
