import pagesRoutes from "./pages";
import authRoutes from "./auth";
import buyerRoutes from "./Buyer/index";
import vendorRoutes from "./Vendor/index";

const routes = [
  ...pagesRoutes,
  ...authRoutes,
  ...buyerRoutes,
  ...vendorRoutes,
];

export default routes;