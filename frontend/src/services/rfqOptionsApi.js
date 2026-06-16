import https from "@services/https";

function unwrap(payload) {
  return payload?.data ?? payload;
}

let cachedFormOptions = null;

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

export async function getCategories() {
  const form = await loadFormOptions();
  return form.categories ?? [];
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

export const rfqOptionsAPI = {
  getDepartments,
  getCategories,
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
};

export default rfqOptionsAPI;
