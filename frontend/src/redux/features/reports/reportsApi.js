import { baseApi } from "@redux/api/baseApi";
import { unwrapResponse } from "@redux/api/helpers";

export const reportsApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getBuyerReport: builder.query({
      query: (params = {}) => ({
        url: "/bid/reports/buyer",
        method: "GET",
        params,
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "Reports", id: "BUYER" }],
    }),

    getVendorReport: builder.query({
      query: (params = {}) => ({
        url: "/bid/reports/vendor",
        method: "GET",
        params,
      }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "Reports", id: "VENDOR" }],
    }),
  }),
});

export const { useGetBuyerReportQuery, useGetVendorReportQuery } = reportsApi;
