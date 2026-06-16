/** Shared API response envelope — single source of truth for frontend and backend. */
export const API_RESPONSE_SHAPE = {
  success: "boolean",
  data: "unknown",
  message: "string | undefined",
};

export function isApiSuccessResponse(payload) {
  return (
    payload &&
    typeof payload === "object" &&
    "success" in payload &&
    payload.success === true
  );
}
