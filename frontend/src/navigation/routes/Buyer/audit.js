import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerAuditRoutes = [
  {
    path: "/buyer/audit-logs",
    component: lazy(() => import("@views/Buyer/AuditLogs")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "auditLogs",
    permissions: ["PROCUREMENT_ADMIN"],
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerAuditRoutes;
