import buyerHomeRoutes from "./home";
import buyerBidsRoutes from "./bids";
import buyerVendorRoutes from "./vendors";
import buyerTeamRoutes from "./team";
import buyerBudgetRoutes from "./budgets";
import buyerPurchaseOrderRoutes from "./purchaseOrders";
import buyerReportRoutes from "./reports";
import buyerHelpRoutes from "./help";
import buyerSettingsRoutes from "./settings";
import buyerAuditRoutes from "./audit";
import iravyaProcurementRoutes from "./iravyaProcurement";
import buyerBillingRoutes from "./billing";

const buyerRoutes = [
  ...buyerHomeRoutes,
  ...buyerBidsRoutes,
  ...buyerVendorRoutes,
  ...buyerTeamRoutes,
  ...buyerBudgetRoutes,
  ...buyerPurchaseOrderRoutes,
  ...buyerReportRoutes,
  ...buyerHelpRoutes,
  ...buyerSettingsRoutes,
  ...buyerAuditRoutes,
  ...iravyaProcurementRoutes,
  ...buyerBillingRoutes,
];

export default buyerRoutes;
