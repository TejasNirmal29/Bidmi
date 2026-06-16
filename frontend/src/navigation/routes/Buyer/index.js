import buyerHomeRoutes from "./home";
import buyerBidsRoutes from "./bids";
import buyerVendorRoutes from "./vendors";
import buyerTeamRoutes from "./team";
import buyerReportRoutes from "./reports";
import buyerSettingsRoutes from "./settings";
import buyerAuditRoutes from "./audit";

const buyerRoutes = [
  ...buyerHomeRoutes,
  ...buyerBidsRoutes,
  ...buyerVendorRoutes,
  ...buyerTeamRoutes,
  ...buyerReportRoutes,
  ...buyerSettingsRoutes,
  ...buyerAuditRoutes,
];

export default buyerRoutes;
