const APP_ORIGIN = "https://bidmi.invalid";
const PLAN_CODE = /^[A-Z0-9_-]{1,40}$/;

export function sanitizeBuyerReturnTo(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return null;
  let target;
  try {
    target = new URL(value, APP_ORIGIN);
  } catch {
    return null;
  }
  if (target.origin !== APP_ORIGIN || !/^\/buyer(?:\/|$)/.test(target.pathname)) return null;
  if (target.pathname !== "/buyer/billing") return target.pathname;

  const planCode = target.searchParams.get("planCode")?.trim().toUpperCase();
  const interval = target.searchParams.get("interval");
  const query = new URLSearchParams();
  if (planCode && PLAN_CODE.test(planCode)) query.set("planCode", planCode);
  if ((interval === "MONTH" || interval === "YEAR") && planCode && PLAN_CODE.test(planCode)) query.set("interval", interval);
  const search = query.toString();
  return `${target.pathname}${search ? `?${search}` : ""}`;
}

export function buyerReturnToFromLoginSearch(search) {
  const params = new URLSearchParams(search);
  const explicit = sanitizeBuyerReturnTo(params.get("returnTo"));
  if (explicit) return explicit;

  const planCode = params.get("planCode")?.trim().toUpperCase();
  if (!planCode || !PLAN_CODE.test(planCode)) return null;
  const interval = params.get("interval");
  const query = new URLSearchParams({ planCode });
  if (interval === "MONTH" || interval === "YEAR") query.set("interval", interval);
  return `/buyer/billing?${query.toString()}`;
}
