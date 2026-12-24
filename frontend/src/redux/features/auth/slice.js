/**
 * src/redux/features/auth/slice.js
 *
 * TOKEN STORAGE STRATEGY
 * ─────────────────────────────────────────────────────────────────
 * Tokens live ONLY in Redux state. redux-persist (configured to
 * whitelist "auth") writes them to localStorage automatically.
 *
 * We do NOT call localStorage.setItem / getItem anywhere in this
 * file. That eliminates the dual-source-of-truth bug where Redux
 * state and localStorage could diverge on a hard refresh.
 *
 * http.js reads the access token from Redux state via store.getState(),
 * with a fallback to the persisted key that redux-persist writes
 * ("persist:root" → parsed → auth.accessToken). See http.js for details.
 * ─────────────────────────────────────────────────────────────────
 */

import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import PREFIXES from "@redux/prefixes";
import Services from "@services";

const { NAME, ACTIONS } = PREFIXES.AUTH;

const initialState = {
  loading: false,

  /**
   * Tokens start null. redux-persist rehydrates them from storage
   * before the first render via PersistGate, so components that read
   * these values will always see the persisted values after mount.
   *
   * NEVER seed these from localStorage here — that bypasses persist
   * and creates a second source of truth.
   */
  accessToken: null,
  refreshToken: null,

  user: null,
  error: null,
  success: null,
  mfaPending: null,
};

// ─── Thunks ───────────────────────────────────────────────────────────────────

export const buyerLogin = createAsyncThunk(
  ACTIONS.BUYER_LOGIN,
  async (payload, { rejectWithValue }) => {
    try {
      return await Services.buyerLogin(payload);
    } catch (error) {
      return rejectWithValue(error);
    }
  },
);

export const vendorLogin = createAsyncThunk(
  ACTIONS.VENDOR_LOGIN,
  async (payload, { rejectWithValue }) => {
    try {
      return await Services.vendorLogin(payload);
    } catch (error) {
      return rejectWithValue(error);
    }
  },
);

export const platformLogin = createAsyncThunk(
  ACTIONS.PLATFORM_LOGIN,
  async (payload, { rejectWithValue }) => {
    try {
      return await Services.platformLogin(payload);
    } catch (error) {
      return rejectWithValue(error);
    }
  },
);

export const forgotPassword = createAsyncThunk(
  ACTIONS.FORGOT_PASSWORD,
  async (payload, { rejectWithValue }) => {
    try {
      return await Services.forgotPassword(payload);
    } catch (error) {
      return rejectWithValue(error);
    }
  },
);

export const resetPassword = createAsyncThunk(
  ACTIONS.RESET_PASSWORD,
  async (payload, { rejectWithValue }) => {
    try {
      return await Services.resetPassword(payload);
    } catch (error) {
      return rejectWithValue(error);
    }
  },
);

export const refreshToken = createAsyncThunk(
  ACTIONS.REFRESH_TOKEN,
  async (payload, { rejectWithValue }) => {
    try {
      return await Services.refreshToken(payload);
    } catch (error) {
      return rejectWithValue(error);
    }
  },
);

export const changePassword = createAsyncThunk(
  ACTIONS.CHANGE_PASSWORD,
  async (payload, { rejectWithValue }) => {
    try {
      return await Services.changePassword(payload);
    } catch (error) {
      return rejectWithValue(error);
    }
  },
);

// ─── Helpers ──────────────────────────────────────────────────────────────────

function decodeJwtPayload(token) {
  try {
    const part = token?.split(".")?.[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

function withPlanClaimsFromToken(user, accessToken) {
  const claims = decodeJwtPayload(accessToken);
  if (!claims) return user;
  return {
    ...user,
    organizationId: claims.organizationId ?? user?.organizationId ?? null,
    planCode: claims.planCode ?? user?.planCode ?? null,
    features: claims.features ?? user?.features ?? null,
    billingEnforced: claims.billingEnforced ?? user?.billingEnforced ?? false,
    hasBillingAccess: claims.hasBillingAccess ?? user?.hasBillingAccess ?? true,
    organizationStatus: claims.organizationStatus ?? user?.organizationStatus ?? null,
  };
}

/**
 * Shared fulfilled handler for buyer / vendor / platform login.
 * Keeps the cases in sync without duplicating logic.
 */
function applyLoginSuccess(state, action) {
  const payload = action.payload.data;
  if (payload.organizationSelectionRequired) {
    state.loading = false;
    state.error = null;
    return;
  }
  if (payload.mfaRequired || payload.mfaSetupRequired) {
    state.loading = false;
    state.error = null;
    state.mfaPending = {
      mfaToken: payload.mfaToken,
      mfaRequired: Boolean(payload.mfaRequired),
      mfaSetupRequired: Boolean(payload.mfaSetupRequired),
      user: payload.user,
    };
    return;
  }

  const { user, tokens } = payload;
  state.loading = false;
  state.error = null;
  state.user = withPlanClaimsFromToken(user, tokens.accessToken);
  state.accessToken = tokens.accessToken;
  state.refreshToken = tokens.refreshToken;
  state.mfaPending = null;
}

// ─── Slice ────────────────────────────────────────────────────────────────────

const authSlice = createSlice({
  name: NAME,
  initialState,

  reducers: {
    /**
     * Called on explicit logout or when the refresh-token call fails.
     * Clearing state here triggers redux-persist to purge the persisted
     * entry on the next storage flush.
     */
    logout: (state) => {
      state.accessToken = null;
      state.refreshToken = null;
      state.user = null;
      state.error = null;
      state.success = null;
      state.mfaPending = null;
    },

    /**
     * Patch the in-memory user object after a profile update without
     * requiring a full re-login.
     */
    updateUser: (state, action) => {
      state.user = { ...state.user, ...action.payload };
    },

    clearMessages: (state) => {
      state.error = null;
      state.success = null;
    },

    /**
     * Called by http.js after a silent token refresh succeeds.
     * Keeps Redux state (and therefore the persisted storage) in sync
     * with the new token pair without going through a full thunk cycle.
     */
    tokenRefreshed: (state, action) => {
      const { accessToken, refreshToken: newRefreshToken } = action.payload;
      state.accessToken = accessToken;
      state.refreshToken = newRefreshToken;
      if (state.user) {
        state.user = withPlanClaimsFromToken(state.user, accessToken);
      }
    },

    mfaLoginComplete: (state, action) => {
      const { user, tokens } = action.payload;
      state.loading = false;
      state.error = null;
      state.user = withPlanClaimsFromToken(user, tokens.accessToken);
      state.accessToken = tokens.accessToken;
      state.refreshToken = tokens.refreshToken;
      state.mfaPending = null;
    },
  },

  extraReducers: (builder) => {
    // ── Buyer Login ─────────────────────────────────────────────────────────
    builder
      .addCase(buyerLogin.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(buyerLogin.fulfilled, applyLoginSuccess)
      .addCase(buyerLogin.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });

    // ── Vendor Login ────────────────────────────────────────────────────────
    builder
      .addCase(vendorLogin.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(vendorLogin.fulfilled, applyLoginSuccess)
      .addCase(vendorLogin.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });

    // ── Platform Login ──────────────────────────────────────────────────────
    builder
      .addCase(platformLogin.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(platformLogin.fulfilled, applyLoginSuccess)
      .addCase(platformLogin.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });

    // ── Forgot Password ─────────────────────────────────────────────────────
    builder
      .addCase(forgotPassword.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(forgotPassword.fulfilled, (state, action) => {
        state.loading = false;
        state.success = action.payload.message;
      })
      .addCase(forgotPassword.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });

    // ── Reset Password ──────────────────────────────────────────────────────
    builder
      .addCase(resetPassword.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(resetPassword.fulfilled, (state, action) => {
        state.loading = false;
        state.success = action.payload.message;
      })
      .addCase(resetPassword.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });

    // ── Refresh Token ───────────────────────────────────────────────────────
    // The happy path is handled by `tokenRefreshed` (dispatched from http.js).
    // This thunk is kept for direct dispatch if needed elsewhere; only the
    // failure case matters here.
    builder
      .addCase(refreshToken.fulfilled, (state, action) => {
        const { accessToken, refreshToken: newRefreshToken } =
          action.payload.data;
        state.accessToken = accessToken;
        state.refreshToken = newRefreshToken;
        state.user = withPlanClaimsFromToken(state.user, accessToken);
      })
      .addCase(refreshToken.rejected, (state) => {
        // Treat a failed explicit refresh the same as logout.
        state.accessToken = null;
        state.refreshToken = null;
        state.user = null;
      });

    // ── Change Password ─────────────────────────────────────────────────────
    builder
      .addCase(changePassword.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(changePassword.fulfilled, (state, action) => {
        state.loading = false;
        state.success = action.payload.message;
      })
      .addCase(changePassword.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });
  },
});

export const { logout, updateUser, clearMessages, tokenRefreshed, mfaLoginComplete } =
  authSlice.actions;

export default authSlice;
