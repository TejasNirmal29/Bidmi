import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerBidsRoutes = [
  {
    path: "/buyer/create-bid",
    component: lazy(() => import("@views/Buyer/CreateBid")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "rfq",
    permissions: ["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"],
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/bids/:id/edit",
    component: lazy(() => import("@views/Buyer/CreateBid")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "rfq",
    permissions: ["PROCUREMENT_ADMIN", "PROCUREMENT_STAFF"],
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/all-bids",
    component: lazy(() => import("@views/Buyer/AllBids")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "rfq",
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/bids/:id",
    component: lazy(() => import("@views/Buyer/BidDetail")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "rfq",
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerBidsRoutes;
