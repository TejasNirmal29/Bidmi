import { baseApi } from "@redux/api/baseApi";

const unwrapResponse = (response) => response?.data?.data ?? response?.data;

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
