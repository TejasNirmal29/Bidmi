import { baseApi } from "@redux/api/baseApi";
import { unwrapResponse } from "@redux/api/helpers";

export const platformApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getPlatformDashboard: builder.query({
      query: () => ({ url: "/platform/dashboard", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformOrgs"],
    }),

    getPlatformBillingSummary: builder.query({
      query: () => ({ url: "/platform/billing/summary", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    getPlatformBillingReadiness: builder.query({
      query: () => ({ url: "/platform/billing/readiness", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    listPlatformBillingTrials: builder.query({
      query: (params) => ({ url: "/platform/billing/trials", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    recoverPlatformBillingTrial: builder.mutation({
      query: ({ organizationId, ...body }) => ({ url: `/platform/billing/trials/organizations/${encodeURIComponent(organizationId)}/recover`, method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBilling"],
    }),
    getPlatformBillingTestMode: builder.query({
      query: () => ({ url: "/platform/billing/test-mode", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    getPlatformBillingTestModeMappings: builder.query({
      query: () => ({ url: "/platform/billing/test-mode/mappings", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    verifyPlatformBillingTestProvider: builder.mutation({
      query: (body) => ({ url: "/platform/billing/test-mode/provider-verification", method: "POST", data: body }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBilling"],
    }),
    enablePlatformBillingTestCheckout: builder.mutation({
      query: (body) => ({ url: "/platform/billing/test-mode/enable", method: "POST", data: body }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBilling"],
    }),
    disablePlatformBillingTestCheckout: builder.mutation({
      query: (body) => ({ url: "/platform/billing/test-mode/disable", method: "POST", data: body }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBilling"],
    }),
    getPlatformBillingPrices: builder.query({
      query: () => ({ url: "/platform/billing/prices", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBillingPrices"],
    }),
    savePlatformBillingPriceDraft: builder.mutation({
      query: (body) => ({ url: "/platform/billing/prices/drafts", method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBillingPrices", "PlatformBilling"],
    }),
    configurePlatformPlanPrice: builder.mutation({
      query: (body) => ({ url: "/platform/billing/prices/catalog", method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBillingPrices", "PlatformBilling", { type: "PlatformPlans", id: "LIST" }],
    }),
    submitPlatformBillingPriceDraft: builder.mutation({
      query: ({ priceId, ...body }) => ({ url: `/platform/billing/prices/drafts/${encodeURIComponent(priceId)}/submit`, method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBillingPrices", "PlatformBilling"],
    }),
    decidePlatformBillingPriceDraft: builder.mutation({
      query: ({ priceId, ...body }) => ({ url: `/platform/billing/prices/drafts/${encodeURIComponent(priceId)}/decision`, method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBillingPrices", "PlatformBilling"],
    }),
    linkPlatformBillingProviderPlan: builder.mutation({
      query: ({ priceId, ...body }) => ({ url: `/platform/billing/prices/${encodeURIComponent(priceId)}/provider-link`, method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBillingPrices", "PlatformBilling"],
    }),
    syncPlatformBillingRazorpayPlan: builder.mutation({
      query: ({ priceId, ...body }) => ({ url: `/platform/billing/prices/${encodeURIComponent(priceId)}/sync-razorpay`, method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBillingPrices", "PlatformBilling", { type: "PlatformPlans", id: "LIST" }],
    }),
    listPlatformBillingOrganizations: builder.query({
      query: (params) => ({ url: "/platform/billing/organizations", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    listPlatformBillingSubscriptions: builder.query({
      query: (params) => ({ url: "/platform/billing/subscriptions", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    getPlatformBillingSubscription: builder.query({
      query: (subscriptionId) => ({ url: `/platform/billing/subscriptions/${encodeURIComponent(subscriptionId)}`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    listPlatformBillingOperations: builder.query({
      query: (params) => ({ url: "/platform/billing/operations", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    getPlatformBillingOperation: builder.query({
      query: (operationId) => ({ url: `/platform/billing/operations/${encodeURIComponent(operationId)}`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    listPlatformBillingPayments: builder.query({
      query: (params) => ({ url: "/platform/billing/payments", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    listPlatformBillingPlanChangeRequests: builder.query({
      query: (params) => ({ url: "/platform/billing/plan-change-requests", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    decidePlatformBillingPlanChangeRequest: builder.mutation({
      query: ({ requestId, ...body }) => ({ url: `/platform/billing/plan-change-requests/${encodeURIComponent(requestId)}/decision`, method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBilling"],
    }),
    listPlatformBillingWebhooks: builder.query({
      query: (params) => ({ url: "/platform/billing/webhooks", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    listPlatformBillingInvoiceReconciliation: builder.query({
      query: (params) => ({ url: "/platform/billing/invoice-reconciliation", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    listPlatformBillingReconciliationRuns: builder.query({
      query: (params) => ({ url: "/platform/billing/reconciliation-runs", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    listPlatformBillingAudit: builder.query({
      query: (params) => ({ url: "/platform/billing/audit", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformBilling"],
    }),
    reconcilePlatformBilling: builder.mutation({
      query: (data) => ({ url: "/platform/billing/reconciliation", method: "POST", data }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformBilling"],
    }),

    listPlans: builder.query({
      query: () => ({
        url: "/platform/plans",
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "PlatformPlans", id: "LIST" }],
    }),

    createPlan: builder.mutation({
      query: (body) => ({
        url: "/platform/plans",
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "PlatformPlans", id: "LIST" }],
    }),

    updatePlan: builder.mutation({
      query: ({ code, ...body }) => ({
        url: `/platform/plans/${code}`,
        method: "PATCH",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [
        { type: "PlatformPlans", id: "LIST" },
        "PlatformOrgs",
      ],
    }),

    duplicatePlan: builder.mutation({
      query: ({ code, ...body }) => ({
        url: `/platform/plans/${code}/duplicate`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "PlatformPlans", id: "LIST" }],
    }),

    listOrganizations: builder.query({
      query: (params) => ({
        url: "/platform/organizations",
        method: "GET",
        params,
      }),
      transformResponse: unwrapResponse,
      providesTags: (result) => {
        const list = Array.isArray(result) ? result : result?.data;
        return list
          ? [
              ...list.map((item) => ({
                type: "PlatformOrgs",
                id: item.id,
              })),
              { type: "PlatformOrgs", id: "LIST" },
            ]
          : [{ type: "PlatformOrgs", id: "LIST" }];
      },
    }),

    getOrganization: builder.query({
      query: (id) => ({
        url: `/platform/organizations/${id}`,
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _error, id) => [{ type: "PlatformOrgs", id }],
    }),

    createOrganization: builder.mutation({
      query: (body) => ({
        url: "/platform/organizations",
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [
        { type: "PlatformOrgs", id: "LIST" },
        "PlatformOrgs",
      ],
    }),

    updateOrganization: builder.mutation({
      query: ({ id, idempotencyKey, ...body }) => ({
        url: `/platform/organizations/${id}`,
        method: "PATCH",
        body,
        ...(idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : {}),
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_r, _e, { id }) => [
        { type: "PlatformOrgs", id: "LIST" },
        { type: "PlatformOrgs", id },
        "PlatformOrgs",
      ],
    }),

    suspendOrganization: builder.mutation({
      query: (id) => ({
        url: `/platform/organizations/${id}/suspend`,
        method: "POST",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_r, _e, id) => [
        { type: "PlatformOrgs", id: "LIST" },
        { type: "PlatformOrgs", id },
        "PlatformOrgs",
      ],
    }),

    activateOrganization: builder.mutation({
      query: (id) => ({
        url: `/platform/organizations/${id}/activate`,
        method: "POST",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_r, _e, id) => [
        { type: "PlatformOrgs", id: "LIST" },
        { type: "PlatformOrgs", id },
        "PlatformOrgs",
      ],
    }),

    assignPlan: builder.mutation({
      query: ({ id, planCode, planPriceId, platformAccessUntil, reason, forcePlanOverride, idempotencyKey }) => ({
        url: `/platform/organizations/${id}/assign-plan`,
        method: "POST",
        body: { planCode, planPriceId, platformAccessUntil, reason, forcePlanOverride },
        ...(idempotencyKey ? { headers: { "Idempotency-Key": idempotencyKey } } : {}),
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_r, _e, { id }) => [
        { type: "PlatformOrgs", id: "LIST" },
        { type: "PlatformOrgs", id },
        "PlatformOrgs",
      ],
    }),

    getIravyaSubscription: builder.query({
      query: (id) => ({ url: `/platform/organizations/${id}/iravya-procurement`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _error, id) => [{ type: "PlatformOrgs", id: `iravya-${id}` }],
    }),

    configureIravyaSubscription: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/platform/organizations/${id}/iravya-procurement`, method: "PUT", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "PlatformOrgs", id: `iravya-${id}` }],
    }),

    listPlatformIravyaRequests: builder.query({
      query: (params) => ({ url: "/platform/iravya-procurement/requests", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "IravyaRequests", id: "PLATFORM_LIST" }],
    }),
    listPlatformIravyaFulfillmentVendors: builder.query({
      query: (params = {}) => ({ url: "/platform/iravya-procurement/fulfillment-vendors", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: ["IravyaRequests"],
    }),
    listPlatformIravyaVendors: builder.query({
      query: (params = {}) => ({ url: "/platform/iravya-procurement/vendors", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _error, arg = {}) => [{ type: "IravyaVendors", id: "LIST" }, { type: "IravyaVendors", id: `LIST_${arg.status ?? "ALL"}_${arg.search ?? ""}` }],
    }),
    getPlatformIravyaVendor: builder.query({
      query: (vendorId) => ({ url: `/platform/iravya-procurement/vendors/${vendorId}`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _error, id) => [{ type: "IravyaVendors", id }],
    }),
    createPlatformIravyaMasterVendor: builder.mutation({
      query: (body) => ({ url: "/platform/iravya-procurement/vendors", method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "IravyaVendors", id: "LIST" }, "IravyaRequests"],
    }),
    updatePlatformIravyaVendor: builder.mutation({
      query: ({ vendorId, ...body }) => ({ url: `/platform/iravya-procurement/vendors/${vendorId}`, method: "PUT", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { vendorId }) => [{ type: "IravyaVendors", id: vendorId }, { type: "IravyaVendors", id: "LIST" }, "IravyaRequests"],
    }),
    setPlatformIravyaVendorStatus: builder.mutation({
      query: ({ vendorId, status }) => ({ url: `/platform/iravya-procurement/vendors/${vendorId}/status`, method: "PATCH", body: { status } }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { vendorId }) => [{ type: "IravyaVendors", id: vendorId }, { type: "IravyaVendors", id: "LIST" }, "IravyaRequests"],
    }),
    getPlatformIravyaRequest: builder.query({
      query: (id) => ({ url: `/platform/iravya-procurement/requests/${id}`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _error, id) => [{ type: "IravyaRequests", id: `PLATFORM_${id}` }],
    }),
    createPlatformIravyaVendor: builder.mutation({
      query: ({ id, itemId, ...body }) => ({ url: `/platform/iravya-procurement/requests/${id}/items/${itemId}/vendors`, method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "IravyaRequests", id: `PLATFORM_${id}` }, "IravyaRequests"],
    }),
    downloadPlatformIravyaRequestAttachment: builder.query({
      query: ({ id, attachmentId }) => ({ url: `/platform/iravya-procurement/requests/${id}/attachments/${attachmentId}`, responseType: "blob" }),
    }),
    savePlatformIravyaOffers: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/platform/iravya-procurement/requests/${id}/offers`, method: "PUT", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "IravyaRequests", id: `PLATFORM_${id}` }, { type: "IravyaRequests", id: "PLATFORM_LIST" }, { type: "IravyaRequests", id }, { type: "IravyaRequests", id: "LIST" }],
    }),
    uploadPlatformIravyaOfferAttachment: builder.mutation({
      query: ({ id, tier, file }) => { const body = new FormData(); body.append("file", file); return { url: `/platform/iravya-procurement/requests/${id}/offer-attachments?tier=${tier}`, method: "POST", body }; },
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "IravyaRequests", id: `PLATFORM_${id}` }],
    }),
    downloadPlatformIravyaOfferAttachment: builder.query({
      query: ({ id, attachmentId }) => ({ url: `/platform/iravya-procurement/requests/${id}/offer-attachments/${attachmentId}`, responseType: "blob" }),
    }),
    getPlatformIravyaMessages: builder.query({
      query: (id) => ({ url: `/platform/iravya-procurement/requests/${id}/messages`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _error, id) => [{ type: "IravyaRequests", id: `PLATFORM_${id}_MESSAGES` }],
    }),
    sendPlatformIravyaMessage: builder.mutation({
      query: ({ id, message }) => ({ url: `/platform/iravya-procurement/requests/${id}/messages`, method: "POST", body: { message } }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "IravyaRequests", id: `PLATFORM_${id}_MESSAGES` }],
    }),
    updatePlatformIravyaStatus: builder.mutation({
      query: ({ id, status }) => ({ url: `/platform/iravya-procurement/requests/${id}/status`, method: "PATCH", body: { status } }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "IravyaRequests", id: `PLATFORM_${id}` }, { type: "IravyaRequests", id: "PLATFORM_LIST" }, { type: "IravyaRequests", id }, { type: "IravyaRequests", id: "LIST" }],
    }),

    listPlatformProcurementCatalogs: builder.query({
      query: (params = {}) => ({ url: "/platform/iravya-procurement/catalogs", method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "PlatformProcurementCatalogs", id: "LIST" }],
    }),
    getPlatformProcurementCatalog: builder.query({
      query: (id) => ({ url: `/platform/iravya-procurement/catalogs/${id}`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _error, id) => [{ type: "PlatformProcurementCatalogs", id }],
    }),
    createPlatformProcurementCatalog: builder.mutation({
      query: (body) => ({ url: "/platform/iravya-procurement/catalogs", method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "PlatformProcurementCatalogs", id: "LIST" }],
    }),
    setPlatformProcurementCatalogStatus: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/platform/iravya-procurement/catalogs/${id}`, method: "PATCH", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "PlatformProcurementCatalogs", id }, { type: "PlatformProcurementCatalogs", id: "LIST" }],
    }),
    createPlatformProcurementCategory: builder.mutation({
      query: ({ catalogId, ...body }) => ({ url: `/platform/iravya-procurement/catalogs/${catalogId}/categories`, method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { catalogId }) => [{ type: "PlatformProcurementCatalogs", id: catalogId }, { type: "PlatformProcurementCatalogs", id: "LIST" }],
    }),
    getPlatformProcurementCategory: builder.query({
      query: ({ id, ...params }) => ({ url: `/platform/iravya-procurement/catalog-categories/${id}`, method: "GET", params }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _error, { id }) => [{ type: "PlatformProcurementCatalogs", id: `category-${id}` }],
    }),
    setPlatformProcurementCategoryStatus: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/platform/iravya-procurement/catalog-categories/${id}`, method: "PATCH", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "PlatformProcurementCatalogs", id: `category-${id}` }, { type: "PlatformProcurementCatalogs", id: "LIST" }, { type: "PlatformProcurementCatalogs" }],
    }),
    createPlatformProcurementItem: builder.mutation({
      query: ({ categoryId, ...body }) => ({ url: `/platform/iravya-procurement/catalog-categories/${categoryId}/items`, method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { categoryId }) => [{ type: "PlatformProcurementCatalogs", id: `category-${categoryId}` }],
    }),
    setPlatformProcurementItemStatus: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/platform/iravya-procurement/catalog-items/${id}`, method: "PATCH", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "PlatformProcurementCatalogs" }],
    }),

    listPlatformOperators: builder.query({
      query: () => ({ url: "/platform/operators", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "PlatformOperators", id: "LIST" }],
    }),

    createPlatformOperator: builder.mutation({
      query: (body) => ({
        url: "/platform/operators",
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "PlatformOperators", id: "LIST" }],
    }),

    updatePlatformOperator: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/platform/operators/${id}`,
        method: "PATCH",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "PlatformOperators", id: "LIST" }],
    }),

    togglePlatformOperator: builder.mutation({
      query: (id) => ({
        url: `/platform/operators/${id}/toggle`,
        method: "PATCH",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "PlatformOperators", id: "LIST" }],
    }),

    listPlatformAudit: builder.query({
      query: (params) => ({
        url: "/platform/audit",
        method: "GET",
        params,
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "PlatformAudit", id: "LIST" }],
    }),

    getPlatformAudit: builder.query({
      query: (id) => ({
        url: `/platform/audit/${id}`,
        method: "GET",
      }),
      transformResponse: unwrapResponse,
    }),

    listPlatformAnnualPlanRequests: builder.query({
      query: (params) => ({
        url: "/platform/annual-plan-requests",
        method: "GET",
        params,
      }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformOrgs"],
    }),

    fulfillPlatformAnnualPlanRequest: builder.mutation({
      query: ({ id, idempotencyKey, ...data }) => ({
        url: `/platform/annual-plan-requests/${encodeURIComponent(id)}/fulfill`,
        method: "POST",
        data,
        headers: {
          "Idempotency-Key":
            idempotencyKey ||
            (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
              ? crypto.randomUUID()
              : `fulfill-${id}-${Date.now()}`),
        },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformOrgs", "PlatformBilling"],
    }),

    cancelPlatformAnnualPlanRequest: builder.mutation({
      query: ({ id, ...data }) => ({
        url: `/platform/annual-plan-requests/${encodeURIComponent(id)}/cancel`,
        method: "POST",
        data,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["PlatformOrgs", "PlatformBilling"],
    }),
  }),
});

export const {
  useGetPlatformDashboardQuery,
  useListPlansQuery,
  useCreatePlanMutation,
  useUpdatePlanMutation,
  useDuplicatePlanMutation,
  useListOrganizationsQuery,
  useGetOrganizationQuery,
  useCreateOrganizationMutation,
  useUpdateOrganizationMutation,
  useSuspendOrganizationMutation,
  useActivateOrganizationMutation,
  useAssignPlanMutation,
  useGetIravyaSubscriptionQuery,
  useConfigureIravyaSubscriptionMutation,
  useListPlatformIravyaRequestsQuery,
  useListPlatformIravyaFulfillmentVendorsQuery,
  useListPlatformIravyaVendorsQuery,
  useGetPlatformIravyaVendorQuery,
  useCreatePlatformIravyaMasterVendorMutation,
  useUpdatePlatformIravyaVendorMutation,
  useSetPlatformIravyaVendorStatusMutation,
  useGetPlatformIravyaRequestQuery,
    useSavePlatformIravyaInternalQuoteMutation,
    useCreatePlatformIravyaVendorMutation,
  useLazyDownloadPlatformIravyaRequestAttachmentQuery,
  useSavePlatformIravyaOffersMutation,
  useUploadPlatformIravyaOfferAttachmentMutation,
  useLazyDownloadPlatformIravyaOfferAttachmentQuery,
  useGetPlatformIravyaMessagesQuery,
  useSendPlatformIravyaMessageMutation,
  useUpdatePlatformIravyaStatusMutation,
  useListPlatformProcurementCatalogsQuery,
  useGetPlatformProcurementCatalogQuery,
  useCreatePlatformProcurementCatalogMutation,
  useSetPlatformProcurementCatalogStatusMutation,
  useCreatePlatformProcurementCategoryMutation,
  useGetPlatformProcurementCategoryQuery,
  useSetPlatformProcurementCategoryStatusMutation,
  useCreatePlatformProcurementItemMutation,
  useSetPlatformProcurementItemStatusMutation,
  useListPlatformOperatorsQuery,
  useCreatePlatformOperatorMutation,
  useUpdatePlatformOperatorMutation,
  useTogglePlatformOperatorMutation,
  useListPlatformAuditQuery,
  useGetPlatformAuditQuery,
  useListPlatformAnnualPlanRequestsQuery,
  useFulfillPlatformAnnualPlanRequestMutation,
  useCancelPlatformAnnualPlanRequestMutation,
  useGetPlatformBillingSummaryQuery,
  useGetPlatformBillingReadinessQuery,
  useListPlatformBillingTrialsQuery,
  useRecoverPlatformBillingTrialMutation,
  useGetPlatformBillingTestModeQuery,
  useGetPlatformBillingTestModeMappingsQuery,
  useLazyGetPlatformBillingTestModeMappingsQuery,
  useVerifyPlatformBillingTestProviderMutation,
  useEnablePlatformBillingTestCheckoutMutation,
  useDisablePlatformBillingTestCheckoutMutation,
  useGetPlatformBillingPricesQuery,
  useConfigurePlatformPlanPriceMutation,
  useSavePlatformBillingPriceDraftMutation,
  useSubmitPlatformBillingPriceDraftMutation,
  useDecidePlatformBillingPriceDraftMutation,
  useLinkPlatformBillingProviderPlanMutation,
  useSyncPlatformBillingRazorpayPlanMutation,
  useListPlatformBillingOrganizationsQuery,
  useListPlatformBillingSubscriptionsQuery,
  useGetPlatformBillingSubscriptionQuery,
  useListPlatformBillingOperationsQuery,
  useGetPlatformBillingOperationQuery,
  useListPlatformBillingPaymentsQuery,
  useListPlatformBillingPlanChangeRequestsQuery,
  useDecidePlatformBillingPlanChangeRequestMutation,
  useListPlatformBillingWebhooksQuery,
  useListPlatformBillingInvoiceReconciliationQuery,
  useListPlatformBillingReconciliationRunsQuery,
  useListPlatformBillingAuditQuery,
  useReconcilePlatformBillingMutation,
} = platformApi;
