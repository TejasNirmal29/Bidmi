import { createApi } from "@reduxjs/toolkit/query/react";
import https from "@services/https";

const axiosBaseQuery =
  ({ baseUrl } = { baseUrl: "" }) =>
  async (args) => {
    try {
      const request = typeof args === "string" ? { url: args } : args;
      const { url, method = "GET", data, body, params, headers, responseType } = request;

      const result = await https({
        url: baseUrl + url,
        method,
        data: data ?? body,
        params,
        headers,
        responseType,
      });
      // The response interceptor returns the full Axios response for binary
      // requests so callers can access headers. RTK Query consumers need its
      // payload, otherwise createObjectURL receives an AxiosResponse object.
      return { data: responseType === "blob" ? result.data : result };
    } catch (err) {
      if (import.meta.env.MODE !== "production" && Number(err?.status) !== 403) {
        console.error("[baseApi]", err?.status, err?.message ?? err?.data?.message ?? err);
      }

      // RTK-Query expects an explicit structure for errors.
      // Mapping it directly to your parsed signature handles cross-compatibility cleanly.
      return {
        error: {
          status: err?.status ?? "CUSTOM_ERROR",
          data: err || { messages: ["Something went wrong!"] },
        },
      };
    }
  };

export const baseApi = createApi({
  reducerPath: "api",
  baseQuery: axiosBaseQuery(),
  tagTypes: [
    "User",
    "BuyerTeam",
    "Vendors",
    "Rfqs",
    "Rfq",
    "Quotations",
    "AuditLogs",
    "PurchaseOrders",
    "VendorInvitations",
    "VendorProfile",
    "Negotiations",
    "Notifications",
    "Reports",
    "Budgets",
    "VendorAwards",
    "VendorEvaluationResults",
    "PlatformPlans",
    "PlatformOrgs",
    "PlatformOperators",
    "PlatformAudit",
    "PlatformBilling",
    "PlatformBillingPrices",
    "OrgPlan",
    "IravyaRequests",
    "IravyaVendors",
    "PlatformProcurementCatalogs",
    "BillingPlans",
    "BillingSubscription",
    "BillingPayments",
    "BillingInvoices",
    "EnterpriseInquiries",
  ],
  endpoints: () => ({}),
});
