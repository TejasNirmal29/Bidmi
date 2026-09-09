import { baseApi } from "@redux/api/baseApi";
import { unwrapResponse } from "@redux/api/helpers";

export const bidApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    // ── Vendors (buyer directory) ─────────────────────────────────────────────
    listVendors: builder.query({
      query: (params = {}) => ({
        url: "/bid/vendors",
        method: "GET",
        params: { page: 1, limit: 50, ...params },
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "Vendors", id: "LIST" }],
    }),

    createVendor: builder.mutation({
      query: (body) => ({
        url: "/bid/vendors",
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "Vendors", id: "LIST" }],
    }),

    getVendor: builder.query({
      query: (id) => ({ url: `/bid/vendors/${id}`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, id) => [{ type: "Vendors", id }],
    }),

    updateVendor: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/bid/vendors/${id}`,
        method: "PATCH",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { id }) => [
        { type: "Vendors", id: "LIST" },
        { type: "Vendors", id },
      ],
    }),

    bulkCreateVendors: builder.mutation({
      query: (file) => {
        const body = new FormData();
        body.append("file", file);
        return {
          url: "/bid/vendors/bulk",
          method: "POST",
          body,
        };
      },
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "Vendors", id: "LIST" }],
    }),

    sendVendorLoginInvite: builder.mutation({
      query: (vendorId) => ({
        url: `/bid/vendors/${vendorId}/send-login-invite`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, vendorId) => [
        { type: "Vendors", id: "LIST" },
        { type: "Vendors", id: vendorId },
      ],
    }),

    deactivateVendor: builder.mutation({
      query: (vendorId) => ({
        url: `/bid/vendors/${vendorId}`,
        method: "DELETE",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, vendorId) => [
        { type: "Vendors", id: "LIST" },
        { type: "Vendors", id: vendorId },
      ],
    }),

    reactivateVendor: builder.mutation({
      query: (vendorId) => ({
        url: `/bid/vendors/${vendorId}/reactivate`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, vendorId) => [
        { type: "Vendors", id: "LIST" },
        { type: "Vendors", id: vendorId },
      ],
    }),

    // ── RFQs ──────────────────────────────────────────────────────────────────
    listRfqs: builder.query({
      query: (params = {}) => ({
        url: "/bid/rfqs",
        method: "GET",
        params: { page: 1, limit: 10, ...params },
      }),
      transformResponse: unwrapResponse,
      providesTags: (result) =>
        result?.data
          ? [
              ...result.data.map(({ id }) => ({ type: "Rfq", id })),
              { type: "Rfqs", id: "LIST" },
            ]
          : [{ type: "Rfqs", id: "LIST" }],
    }),

    getRfq: builder.query({
      query: (id) => ({ url: `/bid/rfqs/${id}`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, id) => [{ type: "Rfq", id }],
    }),

    createRfq: builder.mutation({
      query: (body) => ({ url: "/bid/rfqs", method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "Rfqs", id: "LIST" }],
    }),

    updateRfq: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/bid/rfqs/${id}`,
        method: "PATCH",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { id }) => [
        { type: "Rfq", id },
        { type: "Rfqs", id: "LIST" },
      ],
    }),

    publishRfq: builder.mutation({
      query: (id) => ({
        url: `/bid/rfqs/${id}/publish`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, id) => [
        { type: "Rfq", id },
        { type: "Rfqs", id: "LIST" },
      ],
    }),

    openRfq: builder.mutation({
      query: (id) => ({
        url: `/bid/rfqs/${id}/open`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, id) => [
        { type: "Rfq", id },
        { type: "Rfqs", id: "LIST" },
      ],
    }),

    evaluateRfq: builder.mutation({
      query: (id) => ({
        url: `/bid/rfqs/${id}/evaluate`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, id) => [
        { type: "Rfq", id },
        { type: "Rfqs", id: "LIST" },
        { type: "Rfq", id: `${id}-rankings` },
        { type: "Rfq", id: `${id}-evaluation` },
      ],
    }),

    closeRfq: builder.mutation({
      query: (id) => ({
        url: `/bid/rfqs/${id}/close`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, id) => [
        { type: "Rfq", id },
        { type: "Rfqs", id: "LIST" },
      ],
    }),

    awardRfq: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/bid/rfqs/${id}/award`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { id }) => [
        { type: "Rfq", id },
        { type: "Rfqs", id: "LIST" },
      ],
    }),

    cancelRfq: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/bid/rfqs/${id}/cancel`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { id }) => [
        { type: "Rfq", id },
        { type: "Rfqs", id: "LIST" },
      ],
    }),

    deleteRfq: builder.mutation({
      query: (id) => ({
        url: `/bid/rfqs/${id}`,
        method: "DELETE",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, id) => [
        { type: "Rfq", id },
        { type: "Rfqs", id: "LIST" },
      ],
    }),

    deleteRfqAttachment: builder.mutation({
      query: ({ rfqId, id }) => ({
        url: `/bid/rfqs/${rfqId}/attachments/${id}`,
        method: "DELETE",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
      ],
    }),

    inviteVendor: builder.mutation({
      query: ({ rfqId, vendorId }) => ({
        url: `/bid/rfqs/${rfqId}/invite-vendor`,
        method: "POST",
        body: { vendorId },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [{ type: "Rfq", id: rfqId }],
    }),

    getQuotation: builder.query({
      query: (id) => ({ url: `/bid/quotations/${id}`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, id) => [{ type: "Quotations", id }],
    }),

    getPurchaseOrder: builder.query({
      query: (id) => ({ url: `/bid/purchase-orders/${id}`, method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, id) => [{ type: "PurchaseOrders", id }],
    }),

    listBuyerPurchaseOrders: builder.query({
      query: (params = {}) => ({
        url: "/bid/purchase-orders",
        method: "GET",
        params: { page: 1, limit: 10, ...params },
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "PurchaseOrders", id: "LIST" }],
    }),

    createLegacyPurchaseOrder: builder.mutation({
      query: (body) => ({
        url: "/bid/purchase-orders/legacy",
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [
        { type: "PurchaseOrders", id: "LIST" },
        { type: "Vendors", id: "LIST" },
      ],
    }),

    updatePurchaseOrder: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/bid/purchase-orders/${id}`,
        method: "PATCH",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (result, _err, { id }) => [
        { type: "PurchaseOrders", id },
        { type: "PurchaseOrders", id: "LIST" },
        ...(result?.rfqId ? [{ type: "Rfq", id: result.rfqId }] : []),
      ],
    }),

    generatePurchaseOrder: builder.mutation({
      query: ({ rfqId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/purchase-orders`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "PurchaseOrders", id: "LIST" },
      ],
    }),

    issuePurchaseOrder: builder.mutation({
      query: ({ id, budget, ...rest }) => ({
        url: `/bid/purchase-orders/${id}/issue`,
        method: "POST",
        body: { confirm: true, budget, ...rest },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (result, _err, arg) => [
        { type: "PurchaseOrders", id: arg.id ?? arg },
        { type: "PurchaseOrders", id: "LIST" },
        { type: "Budgets", id: "LIST" },
        { type: "Rfqs", id: "LIST" },
        ...(result?.rfqId ? [{ type: "Rfq", id: result.rfqId }] : []),
      ],
    }),

    getPoBudgetPreview: builder.query({
      query: ({ id, ...params }) => ({
        url: `/bid/purchase-orders/${id}/budget-preview`,
        method: "GET",
        params,
      }),
      transformResponse: unwrapResponse,
    }),

    submitPurchaseOrderApproval: builder.mutation({
      query: (id) => ({
        url: `/bid/purchase-orders/${id}/submit-approval`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (result, _err, id) => [
        { type: "PurchaseOrders", id },
        { type: "PurchaseOrders", id: "LIST" },
        ...(result?.rfqId ? [{ type: "Rfq", id: result.rfqId }] : []),
      ],
    }),

    approvePurchaseOrder: builder.mutation({
      query: (id) => ({
        url: `/bid/purchase-orders/${id}/approve`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (result, _err, id) => [
        { type: "PurchaseOrders", id },
        { type: "PurchaseOrders", id: "LIST" },
      ],
    }),

    rejectPurchaseOrder: builder.mutation({
      query: ({ id, reason }) => ({
        url: `/bid/purchase-orders/${id}/reject`,
        method: "POST",
        body: { reason },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (result, _err, { id }) => [
        { type: "PurchaseOrders", id },
        { type: "PurchaseOrders", id: "LIST" },
      ],
    }),

    amendPurchaseOrder: builder.mutation({
      query: ({ id, reason }) => ({
        url: `/bid/purchase-orders/${id}/amend`,
        method: "POST",
        body: { reason },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (result, _err, { id }) => [
        { type: "PurchaseOrders", id },
        { type: "PurchaseOrders", id: "LIST" },
        ...(result?.id ? [{ type: "PurchaseOrders", id: result.id }] : []),
        ...(result?.rfqId ? [{ type: "Rfq", id: result.rfqId }] : []),
      ],
    }),

    cancelPurchaseOrder: builder.mutation({
      query: (id) => ({
        url: `/bid/purchase-orders/${id}/cancel`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, id) => [
        { type: "PurchaseOrders", id },
        { type: "PurchaseOrders", id: "LIST" },
        { type: "Budgets", id: "LIST" },
        { type: "Rfqs", id: "LIST" },
      ],
    }),

    acknowledgePurchaseOrder: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/bid/purchase-orders/${id}/acknowledge`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { id }) => [
        { type: "PurchaseOrders", id },
        { type: "PurchaseOrders", id: "LIST" },
      ],
    }),

    markPurchaseOrderDelivered: builder.mutation({
      query: ({ id, budget, ...body }) => ({
        url: `/bid/purchase-orders/${id}/deliver`,
        method: "POST",
        body: { ...body, budget },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { id }) => [
        { type: "PurchaseOrders", id },
        { type: "PurchaseOrders", id: "LIST" },
        { type: "Budgets", id: "LIST" },
        { type: "Rfq", id: "LIST" },
      ],
    }),

    addPurchaseOrderDocument: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/bid/purchase-orders/${id}/documents`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { id }) => [
        { type: "PurchaseOrders", id },
        { type: "PurchaseOrders", id: "LIST" },
      ],
    }),

    updatePurchaseOrderDocument: builder.mutation({
      query: ({ id, docId, ...body }) => ({
        url: `/bid/purchase-orders/${id}/documents/${docId}`,
        method: "PATCH",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { id }) => [
        { type: "PurchaseOrders", id },
        { type: "PurchaseOrders", id: "LIST" },
      ],
    }),

    deletePurchaseOrderDocument: builder.mutation({
      query: ({ id, docId }) => ({
        url: `/bid/purchase-orders/${id}/documents/${docId}`,
        method: "DELETE",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { id }) => [
        { type: "PurchaseOrders", id },
        { type: "PurchaseOrders", id: "LIST" },
      ],
    }),

    // ── Audit logs ────────────────────────────────────────────────────────────
    listAuditLogs: builder.query({
      query: (params = {}) => ({
        url: "/bid/audit-logs",
        method: "GET",
        params: { page: 1, limit: 20, ...params },
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "AuditLogs", id: "LIST" }],
    }),

    listRfqAuditLogs: builder.query({
      query: ({ rfqId, ...params }) => ({
        url: `/bid/rfqs/${rfqId}/audit-logs`,
        method: "GET",
        params: { page: 1, limit: 50, ...params },
      }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, { rfqId }) => [
        { type: "AuditLogs", id: rfqId },
      ],
    }),

    // ── Vendor dashboard (vendor portal) ──────────────────────────────────────
    listVendorInvitations: builder.query({
      query: (params = {}) => ({
        url: "/bid/vendor/invitations",
        method: "GET",
        params: { page: 1, limit: 10, ...params },
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "VendorInvitations", id: "LIST" }],
    }),

    getVendorAwardStatus: builder.query({
      query: () => ({ url: "/bid/vendor/award-status", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "VendorAwards", id: "LIST" }],
    }),

    listVendorQuotations: builder.query({
      query: (params = {}) => ({
        url: "/bid/vendor/quotations",
        method: "GET",
        params: { page: 1, limit: 10, ...params },
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "Quotations", id: "LIST" }],
    }),

    listVendorPurchaseOrders: builder.query({
      query: (params = {}) => ({
        url: "/bid/vendor/purchase-orders",
        method: "GET",
        params: { page: 1, limit: 10, ...params },
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "PurchaseOrders", id: "LIST" }],
    }),

    submitQuotation: builder.mutation({
      query: ({ rfqId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/quotations`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-evaluation` },
        { type: "Rfq", id: `${rfqId}-vendor-result` },
        { type: "VendorInvitations", id: "LIST" },
        { type: "Quotations", id: "LIST" },
      ],
    }),

    withdrawQuotation: builder.mutation({
      query: ({ rfqId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/quotations/withdraw`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "VendorInvitations", id: "LIST" },
        { type: "Quotations", id: "LIST" },
      ],
    }),

    reopenRfqForReevaluation: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/bid/rfqs/${id}/reopen-rfq`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { id }) => [
        { type: "Rfq", id },
        { type: "Rfqs", id: "LIST" },
        { type: "VendorInvitations", id: "LIST" },
        { type: "Quotations", id: "LIST" },
        { type: "Rfq", id: `${id}-evaluation` },
      ],
    }),

    completeRfq: builder.mutation({
      query: (id) => ({
        url: `/bid/rfqs/${id}/complete`,
        method: "POST",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, id) => [
        { type: "Rfq", id },
        { type: "Rfqs", id: "LIST" },
      ],
    }),

    getBidRankings: builder.query({
      query: (rfqId) => ({
        url: `/bid/rfqs/${rfqId}/rankings`,
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, rfqId) => [{ type: "Rfq", id: `${rfqId}-rankings` }],
    }),

    saveBidRankings: builder.mutation({
      query: ({ rfqId, rankings }) => ({
        url: `/bid/rfqs/${rfqId}/rankings`,
        method: "PUT",
        body: { rankings },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-rankings` },
      ],
    }),

    computeBidRankings: builder.mutation({
      query: (rfqId) => ({
        url: `/bid/rfqs/${rfqId}/rankings/compute`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, rfqId) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-rankings` },
        { type: "Rfq", id: `${rfqId}-evaluation` },
      ],
    }),

    getEvaluationResults: builder.query({
      query: (rfqId) => ({
        url: `/bid/rfqs/${rfqId}/evaluation-results`,
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, rfqId) => [
        { type: "Rfq", id: `${rfqId}-evaluation` },
      ],
    }),

    approveRankings: builder.mutation({
      query: ({ rfqId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/rankings/approve`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-evaluation` },
      ],
    }),

    publishRankings: builder.mutation({
      query: ({ rfqId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/rankings/publish`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-evaluation` },
      ],
    }),

    updateVendorScores: builder.mutation({
      query: ({ rfqId, vendorId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/vendors/${vendorId}/scores`,
        method: "PUT",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: `${rfqId}-evaluation` },
        { type: "Rfq", id: `${rfqId}-rankings` },
      ],
    }),

    rejectVendor: builder.mutation({
      query: ({ rfqId, vendorId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/vendors/${vendorId}/reject`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: `${rfqId}-evaluation` },
        { type: "Rfq", id: `${rfqId}-rankings` },
      ],
    }),

    disqualifyVendor: builder.mutation({
      query: ({ rfqId, vendorId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/vendors/${vendorId}/disqualify`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: `${rfqId}-evaluation` },
        { type: "Rfq", id: `${rfqId}-rankings` },
      ],
    }),

    overrideVendorRank: builder.mutation({
      query: ({ rfqId, vendorId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/vendors/${vendorId}/override-rank`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-evaluation` },
        { type: "Rfq", id: `${rfqId}-vendor-result` },
        { type: "Rfq", id: `${rfqId}-rankings` },
      ],
    }),

    getVendorEvaluationResult: builder.query({
      query: (rfqId) => ({
        url: `/bid/vendor/rfqs/${rfqId}/evaluation-result`,
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, rfqId) => [
        { type: "Rfq", id: `${rfqId}-vendor-result` },
      ],
    }),

    listVendorEvaluationResults: builder.query({
      query: () => ({
        url: "/bid/vendor/evaluation-results",
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "VendorEvaluationResults", id: "LIST" }],
    }),

    listNegotiations: builder.query({
      query: (rfqId) => ({
        url: `/bid/rfqs/${rfqId}/negotiations`,
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, rfqId) => [
        { type: "Rfq", id: `${rfqId}-negotiations` },
      ],
    }),

    listAllNegotiations: builder.query({
      query: (params = {}) => ({
        url: "/bid/negotiations",
        method: "GET",
        params: { scope: params.scope ?? "live" },
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "Negotiations", id: "BUYER_LIST" }],
    }),

    listVendorNegotiations: builder.query({
      query: (params = {}) => ({
        url: "/bid/vendor/negotiations",
        method: "GET",
        params: { scope: params.scope ?? "live" },
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "Negotiations", id: "VENDOR_LIST" }],
    }),

    openNegotiation: builder.mutation({
      query: ({ rfqId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/negotiations`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-negotiations` },
        { type: "Negotiations", id: "BUYER_LIST" },
        { type: "Negotiations", id: "VENDOR_LIST" },
      ],
    }),

    sendNegotiationMessage: builder.mutation({
      query: ({ rfqId, negotiationId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/negotiations/${negotiationId}/messages`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-negotiations` },
        { type: "Negotiations", id: "BUYER_LIST" },
        { type: "Negotiations", id: "VENDOR_LIST" },
      ],
    }),

    closeNegotiation: builder.mutation({
      query: ({ rfqId, negotiationId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/negotiations/${negotiationId}/close`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-negotiations` },
        { type: "Negotiations", id: "BUYER_LIST" },
        { type: "Negotiations", id: "VENDOR_LIST" },
      ],
    }),

    requestPriceRevision: builder.mutation({
      query: ({ rfqId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/price-revisions`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-evaluation` },
        { type: "Rfq", id: `${rfqId}-vendor-result` },
      ],
    }),

    acceptPriceOffer: builder.mutation({
      query: ({ rfqId, revisionId }) => ({
        url: `/bid/rfqs/${rfqId}/price-revisions/${revisionId}/accept`,
        method: "POST",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-evaluation` },
        { type: "Rfq", id: `${rfqId}-vendor-result` },
        { type: "Quotations", id: "LIST" },
      ],
    }),

    declinePriceOffer: builder.mutation({
      query: ({ rfqId, revisionId }) => ({
        url: `/bid/rfqs/${rfqId}/price-revisions/${revisionId}/decline`,
        method: "POST",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Rfq", id: `${rfqId}-evaluation` },
        { type: "Rfq", id: `${rfqId}-vendor-result` },
      ],
    }),

    listVendorDocuments: builder.query({
      query: (vendorId) => ({
        url: `/bid/vendors/${vendorId}/documents`,
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, vendorId) => [
        { type: "Vendors", id: `${vendorId}-documents` },
      ],
    }),

    addQuotationDocument: builder.mutation({
      query: ({ rfqId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/quotations/documents`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Quotations", id: "LIST" },
      ],
    }),

    deleteQuotationDocument: builder.mutation({
      query: ({ rfqId, docId }) => ({
        url: `/bid/rfqs/${rfqId}/quotations/documents/${docId}`,
        method: "DELETE",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Quotations", id: "LIST" },
      ],
    }),

    replaceQuotationDocument: builder.mutation({
      query: ({ rfqId, docId, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/quotations/documents/${docId}/replace`,
        method: "PUT",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [
        { type: "Rfq", id: rfqId },
        { type: "Quotations", id: "LIST" },
      ],
    }),

    getDocumentRequirements: builder.query({
      query: (rfqId) => ({
        url: `/bid/rfqs/${rfqId}/document-requirements`,
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, rfqId) => [
        { type: "Rfq", id: `${rfqId}-doc-requirements` },
      ],
    }),

    // ── Notifications ─────────────────────────────────────────────────────────
    listNotifications: builder.query({
      query: (params = {}) => ({
        url: "/bid/notifications",
        method: "GET",
        params: { page: 1, limit: 20, ...params },
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "Notifications", id: "LIST" }],
    }),

    getUnreadNotificationCount: builder.query({
      query: () => ({
        url: "/bid/notifications/unread-count",
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "Notifications", id: "COUNT" }],
    }),

    markNotificationRead: builder.mutation({
      query: (id) => ({
        url: `/bid/notifications/${id}/read`,
        method: "PATCH",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [
        { type: "Notifications", id: "LIST" },
        { type: "Notifications", id: "COUNT" },
      ],
    }),

    markAllNotificationsRead: builder.mutation({
      query: () => ({
        url: "/bid/notifications/mark-all-read",
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [
        { type: "Notifications", id: "LIST" },
        { type: "Notifications", id: "COUNT" },
      ],
    }),

    listBudgets: builder.query({
      query: (params = {}) => ({
        url: "/bid/budgets",
        method: "GET",
        params,
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "Budgets", id: "LIST" }],
    }),

    createBudget: builder.mutation({
      query: (body) => ({
        url: "/bid/budgets",
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "Budgets", id: "LIST" }],
    }),

    updateBudget: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/bid/budgets/${id}`,
        method: "PATCH",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "Budgets", id: "LIST" }],
    }),

    deleteBudget: builder.mutation({
      query: (id) => ({
        url: `/bid/budgets/${id}`,
        method: "DELETE",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "Budgets", id: "LIST" }],
    }),

    getBudgetSummary: builder.query({
      query: (id) => ({
        url: `/bid/budgets/${id}/summary`,
        method: "GET",
      }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _err, id) => [{ type: "Budgets", id: `SUMMARY-${id}` }],
    }),

    listBudgetTransactions: builder.query({
      query: (params = {}) => ({
        url: "/bid/budgets/transactions",
        method: "GET",
        params,
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "Budgets", id: "TRANSACTIONS" }],
    }),
  }),
});

export const {
  useListVendorsQuery,
  useGetVendorQuery,
  useCreateVendorMutation,
  useUpdateVendorMutation,
  useBulkCreateVendorsMutation,
  useSendVendorLoginInviteMutation,
  useDeactivateVendorMutation,
  useReactivateVendorMutation,
  useListRfqsQuery,
  useLazyListRfqsQuery,
  useGetRfqQuery,
  useCreateRfqMutation,
  useUpdateRfqMutation,
  usePublishRfqMutation,
  useOpenRfqMutation,
  useEvaluateRfqMutation,
  useCloseRfqMutation,
  useAwardRfqMutation,
  useCancelRfqMutation,
  useDeleteRfqMutation,
  useDeleteRfqAttachmentMutation,
  useInviteVendorMutation,
  useGetQuotationQuery,
  useGetPurchaseOrderQuery,
  useListBuyerPurchaseOrdersQuery,
  useCreateLegacyPurchaseOrderMutation,
  useGeneratePurchaseOrderMutation,
  useUpdatePurchaseOrderMutation,
  useIssuePurchaseOrderMutation,
  useSubmitPurchaseOrderApprovalMutation,
  useApprovePurchaseOrderMutation,
  useRejectPurchaseOrderMutation,
  useAmendPurchaseOrderMutation,
  useCancelPurchaseOrderMutation,
  useAcknowledgePurchaseOrderMutation,
  useMarkPurchaseOrderDeliveredMutation,
  useAddPurchaseOrderDocumentMutation,
  useUpdatePurchaseOrderDocumentMutation,
  useDeletePurchaseOrderDocumentMutation,
  useListAuditLogsQuery,
  useListRfqAuditLogsQuery,
  useListVendorInvitationsQuery,
  useGetVendorAwardStatusQuery,
  useListVendorQuotationsQuery,
  useListVendorPurchaseOrdersQuery,
  useSubmitQuotationMutation,
  useWithdrawQuotationMutation,
  useReopenRfqForReevaluationMutation,
  useCompleteRfqMutation,
  useGetBidRankingsQuery,
  useSaveBidRankingsMutation,
  useComputeBidRankingsMutation,
  useGetEvaluationResultsQuery,
  useApproveRankingsMutation,
  usePublishRankingsMutation,
  useUpdateVendorScoresMutation,
  useRejectVendorMutation,
  useDisqualifyVendorMutation,
  useOverrideVendorRankMutation,
  useGetVendorEvaluationResultQuery,
  useListVendorEvaluationResultsQuery,
  useListNegotiationsQuery,
  useListAllNegotiationsQuery,
  useListVendorNegotiationsQuery,
  useOpenNegotiationMutation,
  useSendNegotiationMessageMutation,
  useCloseNegotiationMutation,
  useRequestPriceRevisionMutation,
  useAcceptPriceOfferMutation,
  useDeclinePriceOfferMutation,
  useListVendorDocumentsQuery,
  useAddQuotationDocumentMutation,
  useDeleteQuotationDocumentMutation,
  useReplaceQuotationDocumentMutation,
  useGetDocumentRequirementsQuery,
  useListNotificationsQuery,
  useLazyListNotificationsQuery,
  useGetUnreadNotificationCountQuery,
  useMarkNotificationReadMutation,
  useMarkAllNotificationsReadMutation,
  useListBudgetsQuery,
  useCreateBudgetMutation,
  useUpdateBudgetMutation,
  useDeleteBudgetMutation,
  useGetBudgetSummaryQuery,
  useListBudgetTransactionsQuery,
  useGetPoBudgetPreviewQuery,
  useLazyGetPoBudgetPreviewQuery,
} = bidApi;
