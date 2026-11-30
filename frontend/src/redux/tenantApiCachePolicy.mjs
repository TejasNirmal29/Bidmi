/**
 * Clear tenant- and actor-scoped API data whenever authenticated identity
 * changes. This covers organization and Buyer-account switches without a
 * required intervening logout.
 */
function identity(user) {
  return `${user?.organizationId ?? ""}\u001f${user?.id ?? user?.userId ?? ""}`;
}

export function resetApiCacheOnAuthContextChange(previousUser, nextUser, apiState, resetApiState) {
  if (identity(previousUser) === identity(nextUser)) return apiState;
  return resetApiState(apiState);
}
