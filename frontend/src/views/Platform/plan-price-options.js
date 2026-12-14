function formatRupees(minor) {
  if (minor == null) return "Price not set";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

function intervalLabel(interval) {
  return interval === "YEAR" ? "year" : "month";
}

export function isOfflinePlanPrice(price) {
  return !price || price.amountMinor == null || price.amountMinor <= 0 || !price.razorpayPlanId;
}

export function formatPlatformDateInput(value) {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(value));
  const part = Object.fromEntries(parts.map(({ type, value: partValue }) => [type, partValue]));
  return `${part.year}-${part.month}-${part.day}`;
}

export function encodePlanPriceSelection(planCode, priceId = "") {
  return `${planCode}::${priceId ?? ""}`;
}

export function decodePlanPriceSelection(value) {
  const [planCode, priceId = ""] = String(value ?? "").split("::");
  return { planCode, planPriceId: priceId || null };
}

export function buildOrganizationPlanOptions(plans, includePlanCodes = [], assignedPrices = []) {
  const included = new Set(includePlanCodes.filter(Boolean));
  const options = (plans ?? [])
    .filter((plan) => (
      plan.isActive !== false &&
      plan.publicationStatus === "PUBLIC" &&
      (plan.isInternal !== true || included.has(plan.code))
    ) || included.has(plan.code))
    .flatMap((plan) => {
      const prices = [...(plan.prices ?? [])].sort((a, b) => {
        if (a.interval !== b.interval) return a.interval === "MONTH" ? -1 : 1;
        return (b.version ?? 0) - (a.version ?? 0);
      });
      if (prices.length === 0) {
        return [{
          label: `${plan.name} (${plan.code}) · No price configured`,
          value: encodePlanPriceSelection(plan.code),
          planCode: plan.code,
          planPriceId: null,
          trialDurationDays: plan.trialDurationDays,
        }];
      }
      const latestByInterval = new Map();
      for (const price of prices) {
        if (!latestByInterval.has(price.interval)) latestByInterval.set(price.interval, price);
      }
      return [...latestByInterval.values()].map((price) => {
        const offline = price.amountMinor === 0;
        const provider = price.razorpayPlanId
          ? `Razorpay linked · ${price.razorpayPlanId}`
          : price.requestedRazorpayPlanId
            ? `Razorpay ID pending verification · ${price.requestedRazorpayPlanId}`
            : offline
              ? "Offline / Custom"
              : "Offline contract · no Razorpay checkout";
        return {
          label: `${plan.name} (${plan.code}) · ${formatRupees(price.amountMinor)} / organization / ${intervalLabel(price.interval)} · ${provider}`,
          value: encodePlanPriceSelection(plan.code, price.id),
          planCode: plan.code,
          planPriceId: price.id,
          trialDurationDays: plan.trialDurationDays,
          price,
        };
      });
    });
  const existingValues = new Set(options.map((option) => option.value));
  for (const price of assignedPrices) {
    if (!price?.id) continue;
    const value = encodePlanPriceSelection(price.plan?.code ?? price.planCode, price.id);
    if (existingValues.has(value)) continue;
    const planCode = price.plan?.code ?? price.planCode ?? "Current plan";
    const offline = price.amountMinor === 0;
    options.push({
      label: `${price.plan?.name ?? planCode} (${planCode}) · ${formatRupees(price.amountMinor)} / organization / ${intervalLabel(price.interval)} · Current assigned price${offline ? " · Offline / Custom" : ""}`,
      value,
      planCode,
      planPriceId: price.id,
      price,
    });
    existingValues.add(value);
  }
  for (const planCode of included) {
    const value = encodePlanPriceSelection(planCode);
    if (existingValues.has(value)) continue;
    const plan = (plans ?? []).find((item) => item.code === planCode);
    options.push({
      label: `${plan?.name ?? planCode} (${planCode}) · Current plan with no assigned price`,
      value,
      planCode,
      planPriceId: null,
    });
    existingValues.add(value);
  }
  return options;
}
