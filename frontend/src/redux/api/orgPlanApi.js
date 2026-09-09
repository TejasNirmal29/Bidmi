import { baseApi } from "@redux/api/baseApi";
import { unwrapResponse } from "@redux/api/helpers";

export const orgPlanApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getOrgPlanUsage: builder.query({
      query: () => ({ url: "/org-plan", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["OrgPlan"],
    }),
  }),
});

export const { useGetOrgPlanUsageQuery } = orgPlanApi;
