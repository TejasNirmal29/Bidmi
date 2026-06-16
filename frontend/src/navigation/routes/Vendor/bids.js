import { lazy } from "react";
import Constants from "@constants";
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

const vendorBidsRoutes = [
  {
    path: "/vendor/all-bids",
    component: lazy(() => import("@views/Vendor/Invitations")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
  },
  {
    path: "/vendor/bids/:id",
    component: lazy(() => import("@views/Vendor/BidDetail")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
  },
];

export default vendorBidsRoutes;
