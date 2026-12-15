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
    acknowledgeTrialWelcome: builder.mutation({
      query: () => ({ url: "/billing/trial/welcome-ack", method: "POST", data: {} }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription"],
    }),
    getBillingCheckoutOperation: builder.query({
      query: (operationId) => ({ url: `/billing/checkout/${encodeURIComponent(operationId)}`, method: "GET" }),
      transformResponse: unwrapResponse,
    }),
    verifyBillingCheckout: builder.mutation({
      query: (data) => ({ url: "/billing/checkout/verify", method: "POST", data }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingPayments", "BillingInvoices", "BillingPlans", "OrgPlan", "User"],
    }),
    reconcileBillingSubscription: builder.mutation({
      query: ({ providerSubscriptionId, razorpayPaymentId }) => ({ url: "/billing/subscription/reconcile", method: "POST", data: { providerSubscriptionId, razorpayPaymentId } }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingPayments", "BillingInvoices", "BillingPlans", "OrgPlan", "User"],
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
    getRazorpayBillingHistory: builder.query({
      query: () => ({ url: "/billing/subscription/provider-history", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingSubscription", "BillingInvoices", "BillingPayments"],
    }),
    getBillingUsage: builder.query({
      query: () => ({ url: "/billing/usage", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["OrgPlan"],
    }),
    getBillingUpgradeAvailability: builder.query({
      query: () => ({ url: "/billing/subscription/upgrade/availability", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingSubscription"],
    }),
    getSyntheticUpgradeAvailability: builder.query({
      query: () => ({ url: "/billing/subscription/upgrade/synthetic/availability", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingSubscription"],
    }),
    createSyntheticUpgradeQuote: builder.mutation({
      query: ({ idempotencyKey, destinationPlanCode }) => ({ url: "/billing/subscription/upgrade/synthetic/quote", method: "POST", data: { destinationPlanCode }, headers: { "Idempotency-Key": idempotencyKey } }),
      transformResponse: unwrapResponse,
    }),
    consentSyntheticUpgrade: builder.mutation({
      query: ({ quoteId, quoteFingerprint, consentVersion, idempotencyKey }) => ({ url: "/billing/subscription/upgrade/synthetic/consent", method: "POST",
        data: { quoteId, quoteFingerprint, consentVersion }, headers: { "Idempotency-Key": idempotencyKey } }),
      transformResponse: unwrapResponse,
    }),
    executeSyntheticUpgrade: builder.mutation({
      query: ({ quoteId, quoteFingerprint, idempotencyKey }) => ({ url: "/billing/subscription/upgrade/synthetic/execute", method: "POST",
        data: { quoteId, quoteFingerprint }, headers: { "Idempotency-Key": idempotencyKey } }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingPayments", "BillingPlans", "OrgPlan", "User"],
    }),
    getSyntheticUpgradeOperation: builder.query({
      query: (operationId) => ({ url: `/billing/subscription/upgrade/synthetic/operations/${encodeURIComponent(operationId)}`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingSubscription"],
    }),
    getLatestSyntheticUpgradeOperation: builder.query({
      query: () => ({ url: "/billing/subscription/upgrade/synthetic/operations/latest", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingSubscription"],
    }),
    createBuyerUpgradeDemoQuote: builder.mutation({
      query: ({ planCode, interval, idempotencyKey }) => ({
        url: "/billing/subscription/upgrade/demo/quote", method: "POST", data: { planCode, interval },
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
    }),
    recordBuyerUpgradeDemoConsent: builder.mutation({
      query: ({ quoteId, fingerprint, acknowledgmentVersion, idempotencyKey }) => ({
        url: "/billing/subscription/upgrade/demo/consent", method: "POST",
        data: { quoteId, fingerprint, acknowledgmentVersion },
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
    }),
    getBuyerUpgradeDemoOperation: builder.query({
      query: (operationId) => ({ url: `/billing/subscription/upgrade/demo/operations/${encodeURIComponent(operationId)}`, method: "GET" }),
      transformResponse: unwrapResponse,
    }),
    getLatestBuyerUpgradeDemoOperation: builder.query({
      query: () => ({ url: "/billing/subscription/upgrade/demo/operations/latest", method: "GET" }),
      transformResponse: unwrapResponse,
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
      invalidatesTags: ["BillingSubscription", "BillingPayments", "BillingPlans", "OrgPlan", "User"],
    }),
    abandonBillingCheckout: builder.mutation({
      query: ({ razorpaySubscriptionId, idempotencyKey }) => ({
        url: "/billing/subscription/checkout/abandon",
        method: "POST",
        data: { razorpaySubscriptionId },
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingPlans", "OrgPlan", "User"],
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
      query: ({ planCode, interval, timing, idempotencyKey }) => ({
        url: "/billing/subscription/change",
        method: "POST",
        data: { planCode, interval, timing },
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription"],
    }),
    verifyBillingPlanChangeReplacement: builder.mutation({
      query: ({ razorpay_payment_id, razorpay_subscription_id, razorpay_signature }) => ({
        url: "/billing/subscription/change/replacement/verify", method: "POST",
        data: { razorpay_payment_id, razorpay_subscription_id, razorpay_signature },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingPlans", "OrgPlan", "User"],
    }),
    startBillingSubscriptionRenewal: builder.mutation({
      query: ({ idempotencyKey }) => ({
        url: "/billing/subscription/renewal", method: "POST", data: {},
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription"],
    }),
    cancelBillingSubscriptionRenewal: builder.mutation({
      query: ({ idempotencyKey }) => ({
        url: "/billing/subscription/renewal/cancel", method: "POST", data: {},
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription"],
    }),
    getScheduledBillingPlanChange: builder.query({
      query: () => ({ url: "/billing/subscription/change/scheduled", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingSubscription"],
    }),
    cancelScheduledBillingPlanChange: builder.mutation({
      query: ({ idempotencyKey }) => ({ url: "/billing/subscription/change/scheduled/cancel", method: "POST", data: {}, headers: { "Idempotency-Key": idempotencyKey } }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingPlans"],
    }),
    withdrawBillingPlanChange: builder.mutation({
      query: (requestId) => ({ url: `/billing/subscription/change/pending/${encodeURIComponent(requestId)}/withdraw`, method: "POST", data: {} }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription"],
    }),
    authorizeBillingPlanChange: builder.mutation({
      query: (requestId) => ({
        url: `/billing/subscription/change/pending/${encodeURIComponent(requestId)}/authorize`,
        method: "POST",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription"],
    }),
    confirmBillingPlanChange: builder.mutation({
      query: ({ requestId, payment }) => ({
        url: `/billing/subscription/change/pending/${encodeURIComponent(requestId)}/confirm`,
        method: "POST",
        data: payment,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingInvoices", "BillingPayments"],
    }),
    simulateCapture: builder.mutation({
      query: (data) => ({ url: "/billing/simulator/capture", method: "POST", data }),
      transformResponse: unwrapResponse,
    }),
    simulateFail: builder.mutation({
      query: (data) => ({ url: "/billing/simulator/fail", method: "POST", data }),
      transformResponse: unwrapResponse,
    }),
    createRazorpayMockUpgradeQuote: builder.mutation({
      query: ({ destinationPlanCode, destinationInterval, idempotencyKey }) => ({
        url: "/billing/subscription/upgrade/razorpay/mock/quote",
        method: "POST",
        data: { destinationPlanCode, destinationInterval },
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
    }),
    recordRazorpayMockUpgradeConsent: builder.mutation({
      query: ({ quoteId, quoteFingerprint, idempotencyKey }) => ({
        url: "/billing/subscription/upgrade/razorpay/mock/consent",
        method: "POST",
        data: { quoteId, quoteFingerprint },
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
    }),
    executeRazorpayMockUpgrade: builder.mutation({
      query: ({ quoteId, quoteFingerprint, idempotencyKey }) => ({
        url: "/billing/subscription/upgrade/razorpay/mock/execute",
        method: "POST",
        data: { quoteId, quoteFingerprint },
        headers: { "Idempotency-Key": idempotencyKey },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription"],
    }),
    abandonRazorpayMockUpgradeCheckout: builder.mutation({
      query: (operationId) => ({
        url: `/billing/subscription/upgrade/razorpay/mock/operations/${encodeURIComponent(operationId)}/abandon`,
        method: "POST",
        data: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingPayments", "BillingPlans", "OrgPlan", "User"],
    }),
    completeRazorpayMockAuthorization: builder.mutation({
      query: ({ operationId, razorpay_payment_id, razorpay_subscription_id, razorpay_signature }) => ({
        url: `/billing/subscription/upgrade/razorpay/mock/operations/${encodeURIComponent(operationId)}/authorization/complete`,
        method: "POST",
        data: { razorpay_payment_id, razorpay_subscription_id, razorpay_signature },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription"],
    }),
    completeRazorpayMockCheckout: builder.mutation({
      query: ({ operationId, razorpay_order_id, razorpay_payment_id, razorpay_signature }) => ({
        url: `/billing/subscription/upgrade/razorpay/mock/operations/${encodeURIComponent(operationId)}/checkout/complete`,
        method: "POST",
        data: { razorpay_order_id, razorpay_payment_id, razorpay_signature },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingPayments", "BillingInvoices", "OrgPlan"],
    }),
    getRazorpayMockUpgradeOperation: builder.query({
      query: (operationId) => ({
        url: `/billing/subscription/upgrade/razorpay/mock/operations/${encodeURIComponent(operationId)}`,
        method: "GET",
      }),
      transformResponse: unwrapResponse,
    }),
    getLatestRazorpayMockUpgradeOperation: builder.query({
      query: () => ({
        url: `/billing/subscription/upgrade/razorpay/mock/operations/latest`,
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingSubscription"],
    }),
    reconcileRazorpayMockUpgradeOperation: builder.mutation({
      query: (operationId) => ({
        url: `/billing/subscription/upgrade/razorpay/mock/operations/${encodeURIComponent(operationId)}/reconcile`,
        method: "POST",
        data: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BillingSubscription", "BillingPayments", "BillingInvoices", "OrgPlan"],
    }),
    getAnnualPlanRequests: builder.query({
      query: () => ({ url: "/billing/annual-requests", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BillingSubscription"],
    }),
    createAnnualPlanRequest: builder.mutation({
      query: (data) => ({
        url: "/billing/annual-requests",
        method: "POST",
        data,
      }),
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
  useAcknowledgeTrialWelcomeMutation,
  useGetBillingCheckoutOperationQuery,
  useVerifyBillingCheckoutMutation,
  useReconcileBillingSubscriptionMutation,
  useCreateBillingCheckoutMutation,
  useStartBillingTrialMutation,
  useGetBillingPaymentsQuery,
  useGetBillingInvoicesQuery,
  useGetRazorpayBillingHistoryQuery,
  useGetBillingUsageQuery,
  useGetBillingUpgradeAvailabilityQuery,
  useGetSyntheticUpgradeAvailabilityQuery,
  useCreateSyntheticUpgradeQuoteMutation,
  useConsentSyntheticUpgradeMutation,
  useExecuteSyntheticUpgradeMutation,
  useGetSyntheticUpgradeOperationQuery,
  useGetLatestSyntheticUpgradeOperationQuery,
  useCreateBuyerUpgradeDemoQuoteMutation,
  useRecordBuyerUpgradeDemoConsentMutation,
  useGetBuyerUpgradeDemoOperationQuery,
  useGetLatestBuyerUpgradeDemoOperationQuery,
  useGetBillingCancellationPreviewQuery,
  useRequestBillingCancellationMutation,
  useAbandonBillingCheckoutMutation,
  usePreviewBillingPlanChangeMutation,
  useGetPendingBillingPlanChangeQuery,
  useRequestBillingPlanChangeMutation,
  useVerifyBillingPlanChangeReplacementMutation,
  useStartBillingSubscriptionRenewalMutation,
  useCancelBillingSubscriptionRenewalMutation,
  useGetScheduledBillingPlanChangeQuery,
  useCancelScheduledBillingPlanChangeMutation,
  useWithdrawBillingPlanChangeMutation,
  useAuthorizeBillingPlanChangeMutation,
  useConfirmBillingPlanChangeMutation,
  useSimulateCaptureMutation,
  useSimulateFailMutation,
  useCreateRazorpayMockUpgradeQuoteMutation,
  useRecordRazorpayMockUpgradeConsentMutation,
  useExecuteRazorpayMockUpgradeMutation,
  useAbandonRazorpayMockUpgradeCheckoutMutation,
  useCompleteRazorpayMockAuthorizationMutation,
  useCompleteRazorpayMockCheckoutMutation,
  useGetRazorpayMockUpgradeOperationQuery,
  useGetLatestRazorpayMockUpgradeOperationQuery,
  useReconcileRazorpayMockUpgradeOperationMutation,
  useGetAnnualPlanRequestsQuery,
  useCreateAnnualPlanRequestMutation,
} = billingApi;
