import vendorHomeRoutes from "./home";
import vendorBidsRoutes from "./bids";
import vendorNegotiationRoutes from "./negotiations";
import vendorProfileRoutes from "./profile";
import vendorPurchaseOrderRoutes from "./purchaseOrders";
import vendorReportRoutes from "./reports";

const vendorRoutes = [
  ...vendorHomeRoutes,
  ...vendorBidsRoutes,
  ...vendorNegotiationRoutes,
  ...vendorPurchaseOrderRoutes,
  ...vendorProfileRoutes,
  ...vendorReportRoutes,
];

export default vendorRoutes;
