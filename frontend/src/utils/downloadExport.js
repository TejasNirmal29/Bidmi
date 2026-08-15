import axios from "axios";
import { store } from "@redux/store";
import Helpers from "@helpers/common";

function apiBaseUrl() {
  const cleaned = (import.meta.env.VITE_BASE_URL ?? "").trim().replace(/\/$/, "");
  if (!cleaned) return "/api/v1";
  if (cleaned.endsWith("/api/v1")) return cleaned;
  return `${cleaned}/api/v1`;
}

async function parseBlobError(error) {
  const data = error?.response?.data;
  if (!(data instanceof Blob)) return Helpers.errorHandler(error?.response?.data ?? error);

  try {
    const text = await data.text();
    const parsed = JSON.parse(text);
    return Helpers.errorHandler(parsed);
  } catch {
    return "Export failed";
  }
}

function filenameFromResponse(response, fallback) {
  const disposition = response.headers["content-disposition"] ?? "";
  const match = disposition.match(/filename="?([^";]+)"?/i);
  return match?.[1] ?? fallback;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 100);
}

/**
 * Download a styled Excel export from the API.
 * @param {string} path - Path under /api/v1 (e.g. "/bid/rfqs/export")
 * @param {{ params?: object, fallbackFilename?: string }} options
 */
export async function downloadExcelExport(path, options = {}) {
  const { params, fallbackFilename } = options;
  const token = store.getState().auth?.accessToken;
  const stamp = new Date().toISOString().slice(0, 10);

  try {
    const response = await axios.get(`${apiBaseUrl()}${path}`, {
      params,
      responseType: "blob",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });

    const filename =
      fallbackFilename ??
      filenameFromResponse(response, `bidmi-export-${stamp}.xlsx`);

    const blob = new Blob([response.data], {
      type:
        response.headers["content-type"] ??
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });

    triggerDownload(blob, filename);
    return filename;
  } catch (error) {
    const message = await parseBlobError(error);
    throw new Error(message);
  }
}

export async function downloadAllBidsExport() {
  return downloadExcelExport("/bid/rfqs/export", {
    fallbackFilename: `bidmi-all-bids-${new Date().toISOString().slice(0, 10)}.xlsx`,
  });
}

export async function downloadRfqDetailExport(rfqId) {
  return downloadExcelExport(`/bid/rfqs/${rfqId}/export`, {
    fallbackFilename: `bidmi-rfq-${String(rfqId).slice(0, 8)}-${new Date().toISOString().slice(0, 10)}.xlsx`,
  });
}

export async function downloadAuditLogsExport(params = {}) {
  return downloadExcelExport("/bid/audit-logs/export", {
    params,
    fallbackFilename: `bidmi-audit-logs-${new Date().toISOString().slice(0, 10)}.xlsx`,
  });
}

export async function downloadVendorsExport() {
  return downloadExcelExport("/bid/vendors/export", {
    fallbackFilename: `bidmi-vendors-${new Date().toISOString().slice(0, 10)}.xlsx`,
  });
}

export async function downloadVendorBulkTemplate() {
  return downloadExcelExport("/bid/vendors/bulk-template", {
    fallbackFilename: "bidmi-vendor-bulk-template.xlsx",
  });
}

export async function downloadBuyerTeamExport() {
  return downloadExcelExport("/auth/buyer-team/export", {
    fallbackFilename: `bidmi-buyer-team-${new Date().toISOString().slice(0, 10)}.xlsx`,
  });
}

export async function downloadBuyerReportExport(params = {}) {
  return downloadExcelExport("/bid/reports/buyer/export", {
    params,
    fallbackFilename: `bidmi-buyer-reports-${new Date().toISOString().slice(0, 10)}.xlsx`,
  });
}

export async function downloadPurchaseOrderPdf(id, fallbackFilename) {
  const token = store.getState().auth?.accessToken;
  try {
    const response = await axios.get(
      `${apiBaseUrl()}/bid/purchase-orders/${id}/export/pdf`,
      {
        responseType: "blob",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      },
    );
    const filename =
      fallbackFilename ??
      filenameFromResponse(response, `purchase-order-${id}.pdf`);
    const blob = new Blob([response.data], {
      type: response.headers["content-type"] ?? "application/pdf",
    });
    triggerDownload(blob, filename);
    return filename;
  } catch (error) {
    const message = await parseBlobError(error);
    throw new Error(message);
  }
}

export async function downloadVendorReportExport(params = {}) {
  return downloadExcelExport("/bid/reports/vendor/export", {
    params,
    fallbackFilename: `bidmi-vendor-reports-${new Date().toISOString().slice(0, 10)}.xlsx`,
  });
}
