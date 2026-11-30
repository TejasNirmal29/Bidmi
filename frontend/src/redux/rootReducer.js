/**
 * src/redux/rootReducer.js
 *
 * On logout we reset the entire Redux state tree by passing `undefined`
 * to appReducer. redux-persist detects the state change and purges the
 * persisted entry on the next storage flush — no manual storage.removeItem
 * call is needed (and calling it directly can race with persist's own flush).
 */

import { combineReducers } from "redux";
import authSlice from "./features/auth/slice";
import { baseApi } from "@redux/api/baseApi";
import { resetApiCacheOnAuthContextChange } from "./tenantApiCachePolicy.mjs";

const slices = {
  auth: authSlice,
};

const appReducer = combineReducers({
  ...Object.fromEntries(
    Object.entries(slices).map(([key, slice]) => [key, slice.reducer]),
  ),
  // RTK-Query cache reducer — NOT persisted (see store.js whitelist).
  [baseApi.reducerPath]: baseApi.reducer,
});

const rootReducer = (state, action) => {
  if (action.type === slices.auth.actions.logout.type) {
    // Returning undefined causes combineReducers to reinitialise every
    // slice to its own initialState. redux-persist sees the cleared auth
    // slice and purges its persisted entry automatically.
    return appReducer(undefined, action);
  }
  const nextState = appReducer(state, action);
  const previousUser = state?.auth?.user ?? null;
  const nextUser = nextState?.auth?.user ?? null;
  if (previousUser?.organizationId !== nextUser?.organizationId || previousUser?.id !== nextUser?.id || previousUser?.userId !== nextUser?.userId) {
    return {
      ...nextState,
      [baseApi.reducerPath]: resetApiCacheOnAuthContextChange(
        previousUser,
        nextUser,
        nextState[baseApi.reducerPath],
        (apiState) => baseApi.reducer(apiState, baseApi.util.resetApiState()),
      ),
    };
  }
  return nextState;
};

export default rootReducer;
