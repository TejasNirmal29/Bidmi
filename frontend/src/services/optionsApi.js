import https from "@services/https";
import { RfqType } from "@constants/rfq";

function unwrap(payload) {
  return payload?.data ?? payload;
}

/** Vendor selection modes for Create RFQ wizard. */
export async function getSelectionModes(rfqType = RfqType.PRIVATE) {
  const res = await https.get("/bid/options/vendor-selection-modes", {
    params: { rfqType },
  });
  return unwrap(res) ?? [];
}

export async function getCategories() {
  const res = await https.get("/bid/options/rfq-form");
  const form = unwrap(res) ?? {};
  return form.categories ?? [];
}

export async function getAllVendors(search = "", page = 1) {
  const res = await https.get("/bid/options/vendors/search", {
    params: { search: search || undefined, page, limit: 50 },
  });
  const result = unwrap(res) ?? {};
  return {
    vendors: (result.data ?? []).map((v) => ({
    id: v.id,
    tradingName: v.name,
    vendorCode: v.code,
    category: v.category,
    categories: v.categories ?? (v.category ? [v.category] : []),
    supplyCategories: v.categories ?? (v.category ? [v.category] : []),
    })),
    pagination: { page: result.page ?? page, totalPages: result.totalPages ?? 1, total: result.total ?? 0 },
  };
}

export async function getVendorsByCategory(category, page = 1) {
  if (!category) return { vendors: [], pagination: { page: 1, totalPages: 1, total: 0 } };
  const res = await https.get("/bid/options/vendors/search", {
    params: { category, page, limit: 50 },
  });
  const result = unwrap(res) ?? {};
  return {
    vendors: (result.data ?? []).map((v) => ({
    id: v.id,
    tradingName: v.name,
    vendorCode: v.code,
    category: v.category,
    categories: v.categories ?? (v.category ? [v.category] : []),
    supplyCategories: v.categories ?? (v.category ? [v.category] : []),
    })),
    pagination: { page: result.page ?? page, totalPages: result.totalPages ?? 1, total: result.total ?? 0 },
  };
}

export const vendorOptionsAPI = {
  getSelectionModes,
  getCategories,
  getAllVendors,
  getVendorsByCategory,
};

export default vendorOptionsAPI;
