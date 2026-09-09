/**
 * src/api/http.js
 *
 * REFRESH TOKEN STRATEGY
 * ─────────────────────────────────────────────────────────────────
 * 1. The access token is read from Redux state (store.getState()).
 *    No localStorage.getItem("accessToken") calls — redux-persist
 *    is the single source of truth.
 *
 * 2. On a 401 the interceptor attempts a silent refresh. While the
 *    refresh call is in-flight, all other failing requests are queued
 *    and replayed once the new token arrives (or rejected on failure).
 *
 * 3. After a successful refresh, new tokens are written to Redux via
 *    `tokenRefreshed`. redux-persist then flushes them to storage
 *    automatically — we never call localStorage.setItem directly.
 *
 * 4. The refresh call uses a separate `axios` instance (`refreshClient`)
 *    that does NOT share the response interceptor. This prevents
 *    infinite retry loops if the refresh endpoint itself returns 401.
 *
 * 5. On refresh failure we dispatch `logout`, which zeroes out Redux
 *    state and lets redux-persist purge the persisted entry.
 * ─────────────────────────────────────────────────────────────────
 */

import axios from "axios";
import qs from "qs";
import { store } from "@redux/store";
import { logout, tokenRefreshed } from "@redux/features/auth/slice";

// ─── Base URL ─────────────────────────────────────────────────────────────────

function normalizeApiBaseUrl(baseUrl) {
  const cleaned = (baseUrl ?? "").trim().replace(/\/$/, "");
  if (!cleaned) return "/api/v1";
  if (cleaned.endsWith("/api/v1")) return cleaned;
  return `${cleaned}/api/v1`;
}

const BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_BASE_URL);

// ─── Axios instances ──────────────────────────────────────────────────────────

/**
 * Main client — all app requests go through this instance.
 * Its response interceptor handles 401 → silent refresh.
 */
const https = axios.create({
  baseURL: BASE_URL,
  paramsSerializer: (params) => qs.stringify(params, { indices: false }),
});

/**
 * Dedicated refresh client — intentionally plain, no interceptors.
 * Using the main `https` instance for the refresh call would risk an
 * infinite loop: refresh 401 → interceptor tries to refresh again → …
 */
const refreshClient = axios.create({ baseURL: BASE_URL });

// ─── Response parsing ─────────────────────────────────────────────────────────

function parseError(messages) {
  if (!messages) {
    return Promise.reject({ messages: ["Something went wrong!"] });
  }

  if (typeof messages === "string") {
    return Promise.reject({ messages: [messages] });
  }

  if (Array.isArray(messages)) {
    return Promise.reject({ messages });
  }

  if (typeof messages === "object") {
    const normalized =
      messages.messages ?? messages.message ?? messages.error ?? "Request failed";
    return Promise.reject({
      messages: Array.isArray(normalized) ? normalized : [normalized],
    });
  }

  return Promise.reject({ messages: ["Something went wrong!"] });
}

function parseBody(response) {
  if (response.status >= 200 && response.status < 300) {
    return response.data;
  }
  if (response.status >= 500) {
    return parseError("Internal Server Error");
  }
  return parseError(
    response.data?.messages ?? response.data?.message ?? "Request failed",
  );
}

// ─── Token helpers ────────────────────────────────────────────────────────────

/**
 * Read the current access token from Redux state.
 * redux-persist guarantees this is populated after rehydration.
 * We never read from localStorage directly.
 */
function getAccessToken() {
  return store.getState().auth?.accessToken ?? null;
}

/**
 * Read the refresh token from Redux state.
 * Same guarantee as above — single source of truth.
 */
function getRefreshToken() {
  return store.getState().auth?.refreshToken ?? null;
}

// ─── Refresh queue ────────────────────────────────────────────────────────────
//
// When multiple requests fail simultaneously with 401, only one refresh call
// is made. The rest are queued here and resolved/rejected once refresh settles.
// Blob fetches (documents.js) share the same in-flight promise via refreshAccessToken.

let isRefreshing = false;
let failedQueue = [];
let refreshInFlight = null;

function processQueue(error, token = null) {
  failedQueue.forEach((p) => (error ? p.reject(error) : p.resolve(token)));
  failedQueue = [];
}

// ─── Silent refresh ───────────────────────────────────────────────────────────

async function silentRefresh() {
  const currentRefreshToken = getRefreshToken();

  if (!currentRefreshToken) {
    throw new Error("No refresh token available");
  }

  const response = await refreshClient.post("/auth/refresh-token", {
    refreshToken: currentRefreshToken,
  });

  // The server returns: { data: { accessToken, refreshToken, expiresIn } }
  const payload = response.data?.data ?? response.data;
  const accessToken = payload.accessToken ?? payload.token;
  const newRefreshToken = payload.refreshToken ?? currentRefreshToken;

  if (!accessToken) {
    throw new Error("Malformed refresh response — no accessToken");
  }

  // Write new tokens to Redux. redux-persist will flush to storage.
  // Do NOT call localStorage.setItem here.
  store.dispatch(tokenRefreshed({ accessToken, refreshToken: newRefreshToken }));

  return accessToken;
}

/** Shared refresh used by the Axios interceptor and authenticated blob fetches. */
export async function refreshAccessToken() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = silentRefresh().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

// ─── Request interceptor ──────────────────────────────────────────────────────

function normalizeRequestPath(requestUrl) {
  const raw = String(requestUrl ?? "");
  try {
    const parsed = raw.includes("://")
      ? new URL(raw)
      : new URL(raw, "http://local.invalid");
    return parsed.pathname.replace(/\/+$/, "") || "/";
  } catch {
    return raw.split("?")[0] ?? "";
  }
}

function isPublicAuthPath(requestUrl) {
  const path = normalizeRequestPath(requestUrl);
  if (!path.includes("/auth/")) return false;
  const authenticatedAuth = [
    "/auth/me",
    "/auth/refresh-token",
    "/auth/change-password",
    "/auth/logout",
    "/auth/logout-all",
    "/auth/mfa/status",
    "/auth/mfa/setup/init-session",
    "/auth/mfa/setup/confirm-session",
    "/auth/mfa/disable",
    "/auth/mfa/backup-codes",
    "/auth/mfa/policy",
    "/auth/buyer-team",
  ];
  return !authenticatedAuth.some(
    (fragment) => path === fragment || path.endsWith(fragment) || path.includes(`${fragment}/`),
  );
}

https.interceptors.request.use(
  (config) => {
    const token = getAccessToken();
    const headers = { ...config.headers };
    if (isPublicAuthPath(config.url)) {
      delete headers.Authorization;
      delete headers.authorization;
    } else if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    // Let the browser set multipart boundary for file uploads.
    if (config.data instanceof FormData) {
      delete headers["Content-Type"];
      delete headers["content-type"];
    }
    config.headers = headers;
    return config;
  },
  (error) => Promise.reject(error),
);

// ─── Response interceptor ────────────────────────────────────────────────────

https.interceptors.response.use(
  (response) =>
    response.config.responseType === "blob" ? response : parseBody(response),

  async (error) => {
    const originalRequest = error.config;
    const status = error?.response?.status;
    const requestUrl = originalRequest?.url ?? "";

    // Determine if the request path belongs to an authentication gateway endpoint.
    // This prevents login failures from executing token refreshes.
    const isAuthRoute = isPublicAuthPath(requestUrl);

    // ── Silent refresh on 401 (Skipped for login/auth endpoints) ──────────────
    if (status === 401 && !isAuthRoute && !originalRequest?._retry) {
      originalRequest._retry = true;

      // Another refresh is already in-flight — queue this request safely
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return https(originalRequest);
          })
          .catch((err) => {
            return Promise.reject(err);
          });
      }

      isRefreshing = true;

      try {
        const accessToken = await refreshAccessToken();
        processQueue(null, accessToken);
        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return https(originalRequest);
      } catch (refreshError) {
        const normalizedError = {
          messages: [refreshError?.response?.data?.message ?? refreshError?.message ?? "Session expired"]
        };
        
        processQueue(normalizedError, null);
        store.dispatch(logout());

        return Promise.reject(normalizedError);
      } finally {
        isRefreshing = false;
      }
    }

    // ── All other errors (including 401 errors from explicit Auth routes) ────
    if (error?.response) {
      // Maps your backend's {"success":false,"message":"Invalid email..."} directly 
      // into your form's parse handler
      return parseError(error.response.data);
    }

    return parseError(error?.message ?? "Network error");
  },
);

export default https;