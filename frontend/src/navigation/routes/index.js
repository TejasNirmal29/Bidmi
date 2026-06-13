import pagesRoutes from "./pages";
import authRoutes from "./auth";
import buyerRoutes from "./Buyer/index";

const routes = [
  ...pagesRoutes,
  ...authRoutes,
  ...buyerRoutes,
];

export default routes;