import { lazy } from "react";
import Constants from "@constants";

const PLATFORM_LOGIN = "/auth/platform";

const platformRoutes = [
  {
    path: `${Constants.Paths.PLATFORM_PROCUREMENT_CATALOGS}/new`,
    component: lazy(() => import("@views/Platform/ProcurementCatalogs/New")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: `${Constants.Paths.PLATFORM_PROCUREMENT_CATALOGS}/:catalogId/categories/new`,
    component: lazy(() => import("@views/Platform/ProcurementCatalogs/Category/New")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: `${Constants.Paths.PLATFORM_PROCUREMENT_CATALOGS}/categories/:categoryId/items/new`,
    component: lazy(() => import("@views/Platform/ProcurementCatalogs/Category/ItemNew")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: `${Constants.Paths.PLATFORM_PROCUREMENT_CATALOGS}/categories/:categoryId`,
    component: lazy(() => import("@views/Platform/ProcurementCatalogs/Category")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: `${Constants.Paths.PLATFORM_PROCUREMENT_CATALOGS}/:catalogId`,
    component: lazy(() => import("@views/Platform/ProcurementCatalogs/Detail")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: Constants.Paths.PLATFORM_HOME,
    component: lazy(() => import("@views/Platform/Home")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: Constants.Paths.PLATFORM_PROCUREMENT_CATALOGS,
    component: lazy(() => import("@views/Platform/ProcurementCatalogs")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: Constants.Paths.PLATFORM_IRAVYA_PROCUREMENT,
    component: lazy(() => import("@views/Platform/IravyaProcurement")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: `${Constants.Paths.PLATFORM_IRAVYA_PROCUREMENT}/vendors`,
    component: lazy(() => import("@views/Platform/IravyaProcurement/Vendors")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: `${Constants.Paths.PLATFORM_IRAVYA_PROCUREMENT}/:id/pricing`,
    component: lazy(() => import("@views/Platform/IravyaProcurement/Detail")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: `${Constants.Paths.PLATFORM_IRAVYA_PROCUREMENT}/:id`,
    component: lazy(() => import("@views/Platform/IravyaProcurement/Detail")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: Constants.Paths.PLATFORM_DASHBOARD,
    component: lazy(() => import("@views/Platform/Dashboard")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: Constants.Paths.PLATFORM_BILLING,
    component: lazy(() => import("@views/Platform/Billing")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: Constants.Paths.PLATFORM_PLANS,
    component: lazy(() => import("@views/Platform/Plans")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: Constants.Paths.PLATFORM_COMPANIES,
    component: lazy(() => import("@views/Platform/Organizations")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: Constants.Paths.PLATFORM_ORG_NEW,
    component: lazy(() => import("@views/Platform/CreateOrganization")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: `${Constants.Paths.PLATFORM_ORG_DETAIL}/:id`,
    component: lazy(() => import("@views/Platform/Organizations/View")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: Constants.Paths.PLATFORM_ADMINS,
    component: lazy(() => import("@views/Platform/Admins")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: Constants.Paths.PLATFORM_AUDIT,
    component: lazy(() => import("@views/Platform/AuditTrail")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
  {
    path: Constants.Paths.PLATFORM_SETTINGS,
    component: lazy(() => import("@views/Platform/Settings")),
    protected: true,
    role: Constants.Role.PLATFORM_SUPER_ADMIN,
    loginPath: PLATFORM_LOGIN,
  },
];

export default platformRoutes;
