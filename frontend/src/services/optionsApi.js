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

export async function getAllVendors(search = "") {
  const res = await https.get("/bid/options/vendors/search", {
    params: { search: search || undefined, limit: 30 },
  });
  const rows = unwrap(res) ?? [];
  return rows.map((v) => ({
    id: v.id,
    tradingName: v.name,
    vendorCode: v.code,
    category: v.category,
    categories: v.categories ?? (v.category ? [v.category] : []),
    supplyCategories: v.categories ?? (v.category ? [v.category] : []),
  }));
}

export async function getVendorsByCategory(category) {
  if (!category) return [];
  const res = await https.get("/bid/options/vendors/search", {
    params: { category, limit: 50 },
  });
  const rows = unwrap(res) ?? [];
  return rows.map((v) => ({
    id: v.id,
    tradingName: v.name,
    vendorCode: v.code,
    category: v.category,
    categories: v.categories ?? (v.category ? [v.category] : []),
    supplyCategories: v.categories ?? (v.category ? [v.category] : []),
  }));
}

export const vendorOptionsAPI = {
  getSelectionModes,
  getCategories,
  getAllVendors,
  getVendorsByCategory,
};

export default vendorOptionsAPI;
