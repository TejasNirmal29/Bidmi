/**
 * Side-effect imports register RTK Query endpoints on baseApi.
 * Imported once from store.js before the store is created.
 */
import "@redux/features/auth/authApi";
import "@redux/features/bid/bidApi";
import "@redux/features/vendor/vendorApi";
import "@redux/features/reports/reportsApi";
import "@redux/api/platformApi";
import "@redux/api/orgPlanApi";
