import { lazy } from "react";
import Constants from "@constants";
import { VENDOR_LOGIN_PATH } from "@constants/vendor";

const vendorIravyaProcurementRoutes = [
  {
    path: "/vendor/iravya-procurement/quotes",
    component: lazy(() => import("@views/Vendor/IravyaProcurementQuotes")),
    protected: true,
    role: Constants.Role.VENDOR,
    loginPath: VENDOR_LOGIN_PATH,
  },
];

export default vendorIravyaProcurementRoutes;
