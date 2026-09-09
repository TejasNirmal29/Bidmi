import { lazy } from "react";
import Constants from "@constants";
import { BUYER_LOGIN_PATH } from "@constants/buyer";

const buyerBudgetRoutes = [
  {
    path: "/buyer/budgets/create",
    component: lazy(() => import("@views/Buyer/BudgetForm")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "budget",
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/budgets/:id/edit",
    component: lazy(() => import("@views/Buyer/BudgetForm")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "budget",
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/budgets/:id",
    component: lazy(() => import("@views/Buyer/BudgetDetail")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "budget",
    loginPath: BUYER_LOGIN_PATH,
  },
  {
    path: "/buyer/budgets",
    component: lazy(() => import("@views/Buyer/Budgets")),
    protected: true,
    role: Constants.Role.BUYER,
    featureKey: "budget",
    loginPath: BUYER_LOGIN_PATH,
  },
];

export default buyerBudgetRoutes;
