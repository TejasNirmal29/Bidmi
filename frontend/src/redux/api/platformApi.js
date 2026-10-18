import { baseApi } from "@redux/api/baseApi";
import { unwrapResponse } from "@redux/api/helpers";

export const platformApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getPlatformDashboard: builder.query({
      query: () => ({ url: "/platform/dashboard", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["PlatformOrgs"],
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
      invalidatesTags: [{ type: "PlatformPlans", id: "LIST" }],
    }),

    listOrganizations: builder.query({
      query: () => ({
        url: "/platform/organizations",
        method: "GET",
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
      query: ({ id, ...body }) => ({
        url: `/platform/organizations/${id}`,
        method: "PATCH",
        body,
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
      query: ({ id, planCode }) => ({
        url: `/platform/organizations/${id}/assign-plan`,
        method: "POST",
        body: { planCode },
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
  }),
});

export const {
  useGetPlatformDashboardQuery,
  useListPlansQuery,
  useCreatePlanMutation,
  useUpdatePlanMutation,
  useListOrganizationsQuery,
  useGetOrganizationQuery,
  useCreateOrganizationMutation,
  useUpdateOrganizationMutation,
  useSuspendOrganizationMutation,
  useActivateOrganizationMutation,
  useAssignPlanMutation,
  useGetIravyaSubscriptionQuery,
  useConfigureIravyaSubscriptionMutation,
  useListPlatformOperatorsQuery,
  useCreatePlatformOperatorMutation,
  useUpdatePlatformOperatorMutation,
  useTogglePlatformOperatorMutation,
  useListPlatformAuditQuery,
  useGetPlatformAuditQuery,
} = platformApi;
