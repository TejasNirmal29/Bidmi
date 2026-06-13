import { lazy } from "react";

const pagesRoutes = [
  {
    path: "/",
    component: lazy(() => import("@views/Landing")),
    protected: false,
  },
];

export default pagesRoutes;
