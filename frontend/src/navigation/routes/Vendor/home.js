import { lazy } from "react";
import Constants from "@constants";
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

const vendorHomeRoutes = [
  {
    path: "/vendor/home",
    component: lazy(() => import("@views/Vendor/Home")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
  },
];

export default vendorHomeRoutes;
