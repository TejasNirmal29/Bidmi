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

    inviteVendor: builder.mutation({
      query: ({ rfqId, vendorId }) => ({
        url: `/bid/rfqs/${rfqId}/invite-vendor`,
        method: "POST",
        body: { vendorId },
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, { rfqId }) => [{ type: "Rfq", id: rfqId }],
    }),

    answerClarification: builder.mutation({
      query: ({ rfqId, id, ...body }) => ({
        url: `/bid/rfqs/${rfqId}/clarifications/${id}/answer`,
        method: "POST",
        body,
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
      query: (id) => ({
        url: `/bid/purchase-orders/${id}/issue`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _err, id) => [
        { type: "PurchaseOrders", id },
        { type: "Rfqs", id: "LIST" },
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
        params,
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "PurchaseOrders", id: "LIST" }],
    }),
  }),
});

export const {
  useListVendorsQuery,
  useListRfqsQuery,
  useLazyListRfqsQuery,
  useGetRfqQuery,
  useCreateRfqMutation,
  useUpdateRfqMutation,
  usePublishRfqMutation,
  useOpenRfqMutation,
  useEvaluateRfqMutation,
  useAwardRfqMutation,
  useCancelRfqMutation,
  useInviteVendorMutation,
  useAnswerClarificationMutation,
  useGetQuotationQuery,
  useGetPurchaseOrderQuery,
  useGeneratePurchaseOrderMutation,
  useIssuePurchaseOrderMutation,
  useListAuditLogsQuery,
  useListRfqAuditLogsQuery,
  useListVendorInvitationsQuery,
  useListVendorQuotationsQuery,
  useListVendorPurchaseOrdersQuery,
} = bidApi;
