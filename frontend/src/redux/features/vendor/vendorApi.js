import { baseApi } from "@redux/api/baseApi";

const unwrapResponse = (response) => response?.data?.data ?? response?.data;

export const vendorApi = baseApi.injectEndpoints({
  endpoints: (builder) => ({
    getVendorProfile: builder.query({
      query: () => ({ url: "/bid/vendor/profile", method: "GET" }),
      transformResponse: unwrapResponse,
      providesTags: [{ type: "VendorProfile", id: "CURRENT" }],
    }),

    updateVendorProfile: builder.mutation({
      query: (body) => ({
        url: "/bid/vendor/profile",
        method: "PATCH",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "VendorProfile", id: "CURRENT" }],
    }),

    addVendorProfileDocument: builder.mutation({
      query: ({ vendorId, ...body }) => ({
        url: `/bid/vendors/${vendorId}/documents`,
        method: "POST",
        body,
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "VendorProfile", id: "CURRENT" }],
    }),

    deleteVendorProfileDocument: builder.mutation({
      query: ({ vendorId, id }) => ({
        url: `/bid/vendors/${vendorId}/documents/${id}`,
        method: "DELETE",
      }),
      transformResponse: unwrapResponse,
      invalidatesTags: [{ type: "VendorProfile", id: "CURRENT" }],
    }),
  }),
});

export const {
  useGetVendorProfileQuery,
  useUpdateVendorProfileMutation,
  useAddVendorProfileDocumentMutation,
  useDeleteVendorProfileDocumentMutation,
} = vendorApi;
