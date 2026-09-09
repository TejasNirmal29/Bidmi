import pagesRoutes from "./pages";
import authRoutes from "./auth";
import buyerRoutes from "./Buyer/index";
import vendorRoutes from "./Vendor/index";
import platformRoutes from "./Platform/index";

const routes = [
  ...pagesRoutes,
  ...authRoutes,
  ...buyerRoutes,
  ...vendorRoutes,
  ...platformRoutes,
];

export default routes;