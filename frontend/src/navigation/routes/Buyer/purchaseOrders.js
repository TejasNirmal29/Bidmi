import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerPurchaseOrderRoutes = [
  {
    path: "/buyer/purchase-orders/old/new",
    component: lazy(() => import("@views/Buyer/LegacyPurchaseOrderForm")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "purchaseOrders",
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/purchase-orders/:id",
    component: lazy(() => import("@views/Buyer/PurchaseOrderDetail")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "purchaseOrders",
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/purchase-orders",
    component: lazy(() => import("@views/Buyer/PurchaseOrders")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "purchaseOrders",
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerPurchaseOrderRoutes;
