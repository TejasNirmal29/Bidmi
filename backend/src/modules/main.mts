import { Router } from "express";
import authRoutes from "./auth/routes.mts";
import bidRouter from "./bid/router.mts";
import uploadRouter from "./upload/router.mts";
import platformRouter from "./platform/router.mts";
import orgPlanRouter from "./org-plan/router.mts";
import billingRouter from "./billing/api/routes.mts";
import enterpriseSalesRouter from "./enterprise-sales/controller.mts";

/** Routers mounted at /api/v1/{name} */
const routes: Record<string, Router> = {
  auth: authRoutes,
  bid: bidRouter,
  upload: uploadRouter,
  platform: platformRouter,
  "org-plan": orgPlanRouter,
  billing: billingRouter,
  "enterprise-sales": enterpriseSalesRouter,
};

export default routes;
