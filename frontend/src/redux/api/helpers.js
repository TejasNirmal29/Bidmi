/** Unwrap { success, data, message } envelopes from the backend. */
export function unwrapResponse(response) {
  return response?.data ?? response;
}
