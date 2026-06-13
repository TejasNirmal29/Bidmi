import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerVendorRoutes = [
  {
    path: "/buyer/vendors",
    component: lazy(() => import("@views/Buyer/Vendors")),
    protected: true,
    role: Constants.Role.BUYER,
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerVendorRoutes;
