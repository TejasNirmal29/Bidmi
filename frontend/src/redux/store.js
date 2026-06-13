/**
 * src/redux/store.js
 *
 * persist whitelist: ["auth"] — only the auth slice is persisted.
 * The RTK-Query cache (baseApi) is intentionally NOT persisted; it
 * refetches on mount, which is the correct behaviour for server data.
 */

import { configureStore } from "@reduxjs/toolkit";
import { createLogger } from "redux-logger";
import {
  persistReducer,
  persistStore,
  FLUSH,
  REHYDRATE,
  PAUSE,
  PERSIST,
  PURGE,
  REGISTER,
} from "redux-persist";
import storageDefault from "redux-persist/lib/storage";
import rootReducer from "./rootReducer";
import { baseApi } from "@redux/api/baseApi";
import "@redux/api";

// ─── Persist config ───────────────────────────────────────────────────────────
const storage = storageDefault.default || storageDefault;
const persistConfig = {
  key: "root",
  storage,
  // Only persist auth. Persisting the full store causes stale RTK-Query
  // cache on reload and bloats localStorage unnecessarily.
  whitelist: ["auth"],
};

const persistedReducer = persistReducer(persistConfig, rootReducer);

// ─── Middleware ───────────────────────────────────────────────────────────────

const isProduction = import.meta.env.MODE === "production";

// Collapsed logger — development only.
const logger = createLogger({ collapsed: true });

// ─── Store ────────────────────────────────────────────────────────────────────

export const store = configureStore({
  reducer: persistedReducer,

  middleware: (getDefaultMiddleware) => {
    const middlewares = getDefaultMiddleware({
      serializableCheck: {
        // redux-persist dispatches these non-serializable actions internally.
        ignoredActions: [FLUSH, REHYDRATE, PAUSE, PERSIST, PURGE, REGISTER],
      },
    });

    if (baseApi?.middleware) {
      middlewares.push(baseApi.middleware);
    } else if (!isProduction) {
      // Surface the missing middleware loudly in dev so it's not silently swallowed.
      console.error(
        "[store] baseApi.middleware is undefined — check for circular imports in @redux/api/baseApi",
      );
    }

    if (!isProduction) {
      middlewares.push(logger);
    }

    return middlewares;
  },

  devTools: !isProduction,
});

export const persistor = persistStore(store);
