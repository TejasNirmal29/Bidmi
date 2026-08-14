import vendorHomeRoutes from "./home";
import vendorBidsRoutes from "./bids";
import vendorNegotiationRoutes from "./negotiations";
import vendorAwardedRoutes from "./awarded";
import vendorProfileRoutes from "./profile";
import vendorPurchaseOrderRoutes from "./purchaseOrders";
import vendorReportRoutes from "./reports";
import vendorHelpRoutes from "./help";

const vendorRoutes = [
  ...vendorHomeRoutes,
  ...vendorBidsRoutes,
  ...vendorNegotiationRoutes,
  ...vendorAwardedRoutes,
  ...vendorPurchaseOrderRoutes,
  ...vendorProfileRoutes,
  ...vendorReportRoutes,
  ...vendorHelpRoutes,
];

export default vendorRoutes;
