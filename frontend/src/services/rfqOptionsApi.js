import https from "@services/https";

function unwrap(payload) {
  return payload?.data ?? payload;
}

let cachedFormOptions = null;

export function clearRfqFormOptionsCache() {
  cachedFormOptions = null;
}

async function loadFormOptions() {
  if (cachedFormOptions) return cachedFormOptions;
  const res = await https.get("/bid/options/rfq-form");
  cachedFormOptions = unwrap(res) ?? {};
  return cachedFormOptions;
}

export async function getDepartments() {
  const form = await loadFormOptions();
  return form.departments ?? [];
}

export async function getCategories(department) {
  const form = await loadFormOptions();
  if (department) {
    const map = form.departmentCategories ?? {};
    const names = Array.isArray(map[department])
      ? map[department]
      : Object.entries(map).find(
          ([key]) => key.toLowerCase() === String(department).toLowerCase(),
        )?.[1];
    if (Array.isArray(names)) {
      return names.map((value) => ({ value, label: value }));
    }
  }
  return form.categories ?? [];
}

export async function getDepartmentCategories() {
  const form = await loadFormOptions();
  return form.departmentCategories ?? {};
}

export async function getCurrencies() {
  const form = await loadFormOptions();
  return form.currencies ?? [];
}

export async function getUomOptions() {
  const form = await loadFormOptions();
  return form.uomOptions ?? [];
}

export async function getTimerUnits() {
  const form = await loadFormOptions();
  return form.timerUnits ?? [];
}

export async function getPaymentTerms() {
  const form = await loadFormOptions();
  return form.paymentTerms ?? [];
}

export async function getPriceRevisionReasons() {
  const form = await loadFormOptions();
  return form.priceRevisionReasons ?? [];
}

export async function getRoles() {
  const form = await loadFormOptions();
  return form.buyerRoles ?? [];
}

export async function getBuyerDocumentTypes() {
  const form = await loadFormOptions();
  return form.buyerDocumentTypes ?? [];
}

export async function getVendorDocumentTypes() {
  const form = await loadFormOptions();
  return form.vendorDocumentTypes ?? [];
}

export async function getDefaultBuyerRequired() {
  const form = await loadFormOptions();
  return form.defaultBuyerRequired ?? [];
}

export async function getDefaultVendorRequired() {
  const form = await loadFormOptions();
  return form.defaultVendorRequired ?? [];
}

export async function updateRfqLists(payload) {
  const res = await https.patch("/bid/options/rfq-lists", payload);
  clearRfqFormOptionsCache();
  return unwrap(res) ?? payload;
}

export async function getPoBranding() {
  const res = await https.get("/bid/options/po-branding");
  return unwrap(res) ?? {};
}

export async function updatePoBranding(payload) {
  const res = await https.patch("/bid/options/po-branding", payload);
  return unwrap(res) ?? payload;
}

export const rfqOptionsAPI = {
  getDepartments,
  getCategories,
  getDepartmentCategories,
  getCurrencies,
  getUomOptions,
  getTimerUnits,
  getPaymentTerms,
  getPriceRevisionReasons,
  getRoles,
  getBuyerDocumentTypes,
  getVendorDocumentTypes,
  getDefaultBuyerRequired,
  getDefaultVendorRequired,
  updateRfqLists,
  getPoBranding,
  updatePoBranding,
  clearRfqFormOptionsCache,
};

export default rfqOptionsAPI;
