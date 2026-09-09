import { lazy } from "react";
import Constants from "@constants";
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

const vendorPurchaseOrderRoutes = [
  {
    path: "/vendor/purchase-orders",
    component: lazy(() => import("@views/Vendor/PurchaseOrders")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
    featureKey: "purchaseOrders",
  },
  {
    path: "/vendor/purchase-orders/:id",
    component: lazy(() => import("@views/Vendor/PurchaseOrderDetail")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
    featureKey: "purchaseOrders",
  },
];

export default vendorPurchaseOrderRoutes;
