import { lazy } from "react";

const pagesRoutes = [
  {
    path: "/plans",
    component: lazy(() => import("@views/Public/Pricing")),
    protected: false,
  },
  {
    path: "/",
    component: lazy(() => import("@views/Landing")),
    protected: false,
  },
];

export default pagesRoutes;
