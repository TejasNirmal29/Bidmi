import buyerHomeRoutes from "./home";
import buyerBidsRoutes from "./bids";
import buyerVendorRoutes from "./vendors";
import buyerReportRoutes from "./reports";
import buyerSettingsRoutes from "./settings";
import buyerAuditRoutes from "./audit";

const buyerRoutes = [
  ...buyerHomeRoutes,
  ...buyerBidsRoutes,
  ...buyerVendorRoutes,
  ...buyerReportRoutes,
  ...buyerSettingsRoutes,
  ...buyerAuditRoutes,
];

export default buyerRoutes;
