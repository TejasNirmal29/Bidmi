import { baseApi } from "@redux/api/baseApi";
import { unwrapResponse } from "@redux/api/helpers";

export const billingApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getPublicBillingCatalog: builder.query({
      query: () => ({ url: "/billing/catalog", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingPlans"],
    }),
    createEnterpriseInquiry: builder.mutation({
      query: (data) => ({ url: "/enterprise-sales/inquiries", method: "POST", data }),
      transformResponse: unwrapResponse,
    }),
    getPlatformEnterpriseInquiries: builder.query({
      query: ({ status, limit = 50 } = {}) => ({ url: "/enterprise-sales/platform/inquiries", method: "GET", params: { status, limit } }),
      transformResponse: unwrapResponse,
      providesTags: ["EnterpriseInquiries"],
    }),
    updatePlatformEnterpriseInquiryStatus: builder.mutation({
      query: ({ id, status }) => ({ url: `/enterprise-sales/platform/inquiries/${encodeURIComponent(id)}/status`, method: "PATCH", data: { status } }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["EnterpriseInquiries"],
    }),
    getBillingPlans: builder.query({
      query: () => ({ url: "/billing/plans", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingPlans"],
    }),
    getBillingSubscription: builder.query({
      query: ({ limit = 20, offset = 0 } = {}) => ({
        url: "/billing/subscription",
        method: "GET",
        params: { limit, offset },
      }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingSubscription"],
    }),
    getBillingCheckoutOperation: builder.query({
      query: (operationId) => ({ url: `/billing/checkout/${encodeURIComponent(operationId)}`, method: "GET" }),
      transformResponse: unwrapResponse,
    }),
    verifyBillingCheckout: builder.mutation({
      query: (data) => ({ url: "/billing/checkout/verify", method: "POST", data }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingPayments", "OrgPlan"],
    }),
    createBillingCheckout: builder.mutation({
      query: ({ planCode, interval, idempotencyKey }) => ({
        url: "/billing/checkout",
        method: "POST",
        data: { planCode, interval },
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription"],
    }),
    startBillingTrial: builder.mutation({
      query: ({ planCode, interval, idempotencyKey }) => ({
        url: "/billing/trial",
        method: "POST",
        data: { planCode, interval },
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingPlans", "BillingSubscription", "OrgPlan"],
    }),
    getBillingPayments: builder.query({
      query: ({ limit = 20, offset = 0 } = {}) => ({
        url: "/billing/payments",
        method: "GET",
        params: { limit, offset },
      }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingPayments"],
    }),
    getBillingInvoices: builder.query({
      query: ({ limit = 20, offset = 0 } = {}) => ({ url: "/billing/invoices", method: "GET", params: { limit, offset } }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingInvoices"],
    }),
    getBillingInvoiceDocument: builder.query({
      query: (invoiceId) => ({ url: `/billing/invoices/${encodeURIComponent(invoiceId)}/download`, responseType: "blob" }),
    }),
    getBillingUsage: builder.query({
      query: () => ({ url: "/billing/usage", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["OrgPlan"],
    }),
    getBillingCancellationPreview: builder.query({
      query: () => ({ url: "/billing/subscription/cancellation/preview", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingSubscription"],
    }),
    requestBillingCancellation: builder.mutation({
      query: ({ idempotencyKey }) => ({
        url: "/billing/subscription/cancellation",
        method: "POST",
        data: {},
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingPayments", "BillingPlans"],
    }),
    previewBillingPlanChange: builder.mutation({
      query: ({ planCode, interval }) => ({ url: "/billing/subscription/change/preview", method: "POST", data: { planCode, interval } }),
      transformResponse: unwrapResponse,
    }),
    getPendingBillingPlanChange: builder.query({
      query: () => ({ url: "/billing/subscription/change/pending", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingSubscription"],
    }),
    requestBillingPlanChange: builder.mutation({
      query: ({ planCode, interval, idempotencyKey }) => ({
        url: "/billing/subscription/change",
        method: "POST",
        data: { planCode, interval },
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription"],
    }),
    withdrawBillingPlanChange: builder.mutation({
      query: (requestId) => ({ url: `/billing/subscription/change/pending/${encodeURIComponent(requestId)}/withdraw`, method: "POST", data: {} }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription"],
    }),
  }),
});

export const {
  useGetPublicBillingCatalogQuery,
  useCreateEnterpriseInquiryMutation,
  useGetPlatformEnterpriseInquiriesQuery,
  useUpdatePlatformEnterpriseInquiryStatusMutation,
  useGetBillingPlansQuery,
  useGetBillingSubscriptionQuery,
  useGetBillingCheckoutOperationQuery,
  useVerifyBillingCheckoutMutation,
  useCreateBillingCheckoutMutation,
  useStartBillingTrialMutation,
  useGetBillingPaymentsQuery,
  useGetBillingInvoicesQuery,
  useLazyGetBillingInvoiceDocumentQuery,
  useGetBillingUsageQuery,
  useGetBillingCancellationPreviewQuery,
  useRequestBillingCancellationMutation,
  usePreviewBillingPlanChangeMutation,
  useGetPendingBillingPlanChangeQuery,
  useRequestBillingPlanChangeMutation,
  useWithdrawBillingPlanChangeMutation,
} = billingApi;
