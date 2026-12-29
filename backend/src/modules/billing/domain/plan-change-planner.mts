import { classifyCustomerPlanChange, customerPlanChangeBlocker } from "./customer-plan-change-policy.mts";

export interface PlanLimits {
  maxVendors: number | null;
  maxEmployees: number | null;
  maxSuperAdmins: number | null;
  storageMb: number | null;
}

export interface PlanUsage {
  vendors: number;
  employees: number;
  superAdmins: number;
  storageUsedMb: number;
}

export function planChangePreview(input: {
  currentPlanCode: string;
  currentInterval: "MONTH" | "YEAR" | null;
  targetPlanCode: string;
  targetInterval: "MONTH" | "YEAR";
  currentFeatures: Record<string, boolean>;
  targetFeatures: Record<string, boolean>;
  targetLimits: PlanLimits;
  usage: PlanUsage;
  priceAvailable: boolean;
  subscriptionStatus: string | null;
}) {
  // Authenticated billing administrators may make ordinary plan changes
  // directly. Provider verification and quota checks remain the safeguards.
  const blockers: string[] = [];
  if (!input.priceAvailable) blockers.push("an approved current price is unavailable for the target plan and interval");
  if (!input.subscriptionStatus || !["ACTIVE", "PAST_DUE", "SCHEDULED_CANCELLATION"].includes(input.subscriptionStatus)) {
    blockers.push("a current subscription is required for a plan change");
  }
  if (input.currentPlanCode === input.targetPlanCode && input.currentInterval === input.targetInterval) blockers.push("target plan and interval already match the current subscription");

  const quantities: Array<{ key: keyof PlanLimits; used: number; label: string }> = [
    { key: "maxVendors", used: input.usage.vendors, label: "vendors" },
    { key: "maxEmployees", used: input.usage.employees, label: "employees" },
    { key: "maxSuperAdmins", used: input.usage.superAdmins, label: "organization administrators" },
    { key: "storageMb", used: input.usage.storageUsedMb, label: "storage (MB)" },
  ];
  const overQuota = quantities.flatMap(({ key, used, label }) => {
    const limit = input.targetLimits[key];
    return limit != null && used > limit ? [{ resource: label, used, targetLimit: limit }] : [];
  });
  const currentFeatureKeys = new Set(Object.keys(input.currentFeatures));
  const featureKeys = new Set([...currentFeatureKeys, ...Object.keys(input.targetFeatures)]);
  const featureChanges = [...featureKeys].flatMap((key) => input.currentFeatures[key] === input.targetFeatures[key]
    ? [] : [{ feature: key, currentlyEnabled: input.currentFeatures[key] === true, targetEnabled: input.targetFeatures[key] === true }]);

  if (overQuota.length) {
    blockers.push("current usage exceeds one or more target plan quotas");
  }
  const direction = classifyCustomerPlanChange(input);
  const changeBlocker = customerPlanChangeBlocker(direction);
  if (changeBlocker) blockers.push(changeBlocker);
  return {
    allowed: blockers.length === 0,
    requestAvailable: input.priceAvailable &&
      input.subscriptionStatus === "ACTIVE" &&
      !changeBlocker &&
      !(input.currentPlanCode === input.targetPlanCode && input.currentInterval === input.targetInterval),
    requestBlockers: [
      ...(!input.priceAvailable ? ["an approved current price is unavailable for the target plan and interval"] : []),
      ...(input.subscriptionStatus === "SCHEDULED_CANCELLATION"
        ? ["A plan change cannot be requested while cancellation is scheduled. Renew or keep your subscription first."]
        : !input.subscriptionStatus || input.subscriptionStatus !== "ACTIVE"
          ? ["an active subscription is required to request a plan change"]
          : []),
      ...(changeBlocker ? [changeBlocker] : []),
    ],
    current: { planCode: input.currentPlanCode, interval: input.currentInterval },
    target: { planCode: input.targetPlanCode, interval: input.targetInterval },
    direction,
    effectiveTiming: "BUYER_SELECTED",
    prorationTreatment: "PROVIDER_MANAGED",
    overQuota,
    featureChanges,
    resourceHandling: "No resources will be removed. Resolve any quota excess manually before applying an approved downgrade.",
    blockers,
  };
}
