import { baseApi } from "@redux/api/baseApi";
import { unwrapResponse } from "@redux/api/helpers";

export const iravyaProcurementApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getIravyaSubscriptionSummary: builder.query({
      query: () => ({ url: "/bid/iravya-procurement/subscription/summary" }),
      transformResponse: unwrapResponse,
      providesTags: ["IravyaRequests"],
    }),
    getIravyaConfig: builder.query({
      query: () => ({ url: "/bid/iravya-procurement/subscription" }),
      transformResponse: unwrapResponse,
      providesTags: ["IravyaRequests"],
    }),
    getIravyaCatalog: builder.query({
      query: (params) => ({ url: "/bid/iravya-procurement/catalog", params }),
      transformResponse: unwrapResponse,
    }),
    listIravyaRequests: builder.query({
      query: (params) => ({ url: "/bid/iravya-procurement/requests", params }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "IravyaRequests", id: "LIST" }],
    }),
    getIravyaRequest: builder.query({
      query: (id) => ({ url: `/bid/iravya-procurement/requests/${id}` }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _error, id) => [{ type: "IravyaRequests", id }],
    }),
    getIravyaMessages: builder.query({
      query: (id) => ({ url: `/bid/iravya-procurement/requests/${id}/messages` }),
      transformResponse: unwrapResponse,
      providesTags: (_result, _error, id) => [{ type: "IravyaRequests", id: `${id}-messages` }],
    }),
    sendIravyaMessage: builder.mutation({
      query: ({ id, message }) => ({ url: `/bid/iravya-procurement/requests/${id}/messages`, method: "POST", body: { message } }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "IravyaRequests", id: `${id}-messages` }],
    }),
    downloadIravyaOfferAttachment: builder.mutation({
      query: ({ id, tier, attachmentId }) => ({ url: `/bid/iravya-procurement/requests/${id}/offers/${tier}/attachments/${attachmentId}`, responseType: "blob" }),
    }),
    createIravyaRequest: builder.mutation({
      query: (body) => ({ url: "/bid/iravya-procurement/requests", method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "IravyaRequests", id: "LIST" }],
    }),
    updateIravyaRequest: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/bid/iravya-procurement/requests/${id}`, method: "PATCH", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "IravyaRequests", id }, { type: "IravyaRequests", id: "LIST" }],
    }),
    submitIravyaRequest: builder.mutation({
      query: (id) => ({ url: `/bid/iravya-procurement/requests/${id}/submit`, method: "POST" }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, id) => [{ type: "IravyaRequests", id }, { type: "IravyaRequests", id: "LIST" }],
    }),
    reviewIravyaRequest: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/bid/iravya-procurement/requests/${id}/review`, method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "IravyaRequests", id }, { type: "IravyaRequests", id: "LIST" }],
    }),
    selectIravyaOffer: builder.mutation({
      query: ({ id, tier }) => ({ url: `/bid/iravya-procurement/requests/${id}/select-offer`, method: "POST", body: { tier } }),
      transformResponse: unwrapResponse,
      invalidatesTags: (_result, _error, { id }) => [{ type: "IravyaRequests", id }, { type: "IravyaRequests", id: "LIST" }],
    }),
    getVendorIravyaQuotes: builder.query({
      query: () => ({ url: "/bid/vendor/iravya-procurement/quotes" }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "IravyaRequests", id: "VENDOR_QUOTES" }],
    }),
    submitVendorIravyaQuote: builder.mutation({
      query: ({ id, ...body }) => ({ url: `/bid/vendor/iravya-procurement/quotes/${id}`, method: "POST", body }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "IravyaRequests", id: "VENDOR_QUOTES" }],
    }),
    declineVendorIravyaQuote: builder.mutation({
      query: ({ id, reason }) => ({ url: `/bid/vendor/iravya-procurement/quotes/${id}/decline`, method: "POST", body: { reason } }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "IravyaRequests", id: "VENDOR_QUOTES" }],
    }),
  }),
});

export const {
  useGetIravyaSubscriptionSummaryQuery,
  useGetIravyaConfigQuery,
  useGetIravyaCatalogQuery,
  useListIravyaRequestsQuery,
  useGetIravyaRequestQuery,
  useGetIravyaMessagesQuery,
  useSendIravyaMessageMutation,
  useDownloadIravyaOfferAttachmentMutation,
  useCreateIravyaRequestMutation,
  useUpdateIravyaRequestMutation,
  useSubmitIravyaRequestMutation,
  useReviewIravyaRequestMutation,
  useSelectIravyaOfferMutation,
  useGetVendorIravyaQuotesQuery,
  useSubmitVendorIravyaQuoteMutation,
  useDeclineVendorIravyaQuoteMutation,
} = iravyaProcurementApi;
