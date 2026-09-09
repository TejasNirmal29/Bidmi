import { baseApi } from "@redux/api/baseApi";
import { unwrapResponse } from "@redux/api/helpers";
import { updateUser, logout } from "./slice";

export const authApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getMe: builder.query({
      query: () => ({ url: "/auth/me", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["User"],
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          if (data) dispatch(updateUser(data));
        } catch (err) {
          const status = err?.error?.status ?? err?.meta?.response?.status;
          if (status === 401) {
            dispatch(logout());
            dispatch(baseApi.util.resetApiState());
          }
        }
      },
    }),

    getBuyerTeam: builder.query({
      query: () => ({ url: "/auth/buyer-team", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: ["BuyerTeam"],
    }),

    updateBuyerTeamPermission: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/auth/buyer-team/${id}/permission`,
        method: "PATCH",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BuyerTeam", "User"],
    }),

    updateBuyerTeamMember: builder.mutation({
      query: ({ id, ...body }) => ({
        url: `/auth/buyer-team/${id}`,
        method: "PATCH",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BuyerTeam", "User"],
    }),

    sendBuyerTeamPasswordReset: builder.mutation({
      query: ({ id }) => ({
        url: `/auth/buyer-team/${id}/reset-password`,
        method: "POST",
        body: {},
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BuyerTeam"],
    }),

    createBuyerTeamMember: builder.mutation({
      query: (body) => ({
        url: "/auth/buyer-team",
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BuyerTeam"],
    }),

    deactivateBuyerTeamMember: builder.mutation({
      query: ({ id }) => ({
        url: `/auth/buyer-team/${id}`,
        method: "DELETE",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: ["BuyerTeam"],
    }),

    logout: builder.mutation({
      query: () => ({ url: "/auth/logout", method: "POST", body: {} }),
      transformResponse: unwrapResponse,
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          await queryFulfilled;
        } finally {
          dispatch(logout());
          dispatch(baseApi.util.resetApiState());
        }
      },
    }),

    logoutAllDevices: builder.mutation({
      query: () => ({ url: "/auth/logout-all", method: "POST", body: {} }),
      transformResponse: unwrapResponse,
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          await queryFulfilled;
        } finally {
          dispatch(logout());
          dispatch(baseApi.util.resetApiState());
        }
      },
    }),
  }),
});

export const {
  useGetMeQuery,
  useLazyGetMeQuery,
  useGetBuyerTeamQuery,
  useUpdateBuyerTeamPermissionMutation,
  useUpdateBuyerTeamMemberMutation,
  useSendBuyerTeamPasswordResetMutation,
  useCreateBuyerTeamMemberMutation,
  useDeactivateBuyerTeamMemberMutation,
  useLogoutMutation,
  useLogoutAllDevicesMutation,
} = authApi;
