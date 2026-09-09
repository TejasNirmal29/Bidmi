import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerVendorRoutes = [
  {
    path: "/buyer/vendors/create",
    component: lazy(() => import("@views/Buyer/CreateVendor")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "vendorPortal",
    permissions: ["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"],
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/vendors/:id/edit",
    component: lazy(() => import("@views/Buyer/CreateVendor")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "vendorPortal",
    permissions: ["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"],
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/vendors/:id",
    component: lazy(() => import("@views/Buyer/VendorDetail")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "vendorPortal",
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/vendors",
    component: lazy(() => import("@views/Buyer/Vendors")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "vendorPortal",
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerVendorRoutes;
