import { isRazorpayTestMode, readRazorpayConfig } from "../providers/razorpay/config.mts";
import { CommercialPolicySchema, cancellationPolicyBlockers, commercialPolicyBlockers, entitlementActivationPolicyBlockers, planChangePolicyBlockers, PENDING_COMMERCIAL_POLICY } from "./commercial-policy.mts";
import { readCommercialPolicy } from "./commercial-policy-runtime.mts";
import { readEmailOutboxWorkerConfig } from "../../notification/email-outbox-worker-config.mts";
import { REQUIRED_PLAN_MAPPINGS } from "./required-plan-mappings.mts";

export type PreflightStatus = "VALID" | "MISSING" | "INVALID" | "DISABLED";
export interface ReleaseConfigPreflight {
  ready: boolean;
  checks: Record<string, PreflightStatus>;
}

const requiredVariants = REQUIRED_PLAN_MAPPINGS;
const nonEmpty = (value: string | null | undefined): boolean => Boolean(value?.trim());
const approvedReference = (value: string | null | undefined): boolean => typeof value === "string"
  && value.trim().length > 0 && !/(?:synthetic|fixture|placeholder|pending|example|dummy)/i.test(value);

function approvalStatus(approved: boolean, reference: string | null | undefined): PreflightStatus {
  if (!approved || !nonEmpty(reference)) return "MISSING";
  return approvedReference(reference) ? "VALID" : "INVALID";
}

/** Read-only release checks. This function never starts workers or provider clients. */
export function evaluateReleaseConfigPreflight(
  env: NodeJS.ProcessEnv = process.env,
  evidence: unknown = undefined,
): ReleaseConfigPreflight {
  const checks: Record<string, PreflightStatus> = {};
  let razorpay;
  try { razorpay = readRazorpayConfig(env); } catch { razorpay = undefined; }
  checks.razorpayTestMode = isRazorpayTestMode(env) && razorpay?.mode === "razorpay_test" && razorpay.enabled && razorpay.keyId?.startsWith("rzp_test_") ? "VALID" : "MISSING";
  checks.liveModeDisabled = razorpay?.mode !== "razorpay_live" && env.BILLING_LIVE_MODE_AUTHORIZED !== "true" ? "VALID" : "INVALID";
  checks.testModeApproval = env.BILLING_RAZORPAY_TEST_APPROVED === "true"
    ? (approvedReference(env.BILLING_RAZORPAY_TEST_APPROVAL_REF) ? "VALID" : "MISSING") : "MISSING";

  let policy = PENDING_COMMERCIAL_POLICY;
  let policyValid = false;
  try {
    policy = readCommercialPolicy(env);
    policyValid = CommercialPolicySchema.safeParse(policy).success;
  } catch { /* status-only diagnostics */ }
  const planIds = policy.prices.map((price) => price.razorpayPlanId);
  const variantCheckKeys = requiredVariants.map((variant) => {
    const matches = policy.prices.filter((price) => price.planCode === variant.planCode && price.interval === variant.interval);
    const key = variant.key.toLowerCase();
    const checkKey = `plan_${key}`;
    if (matches.length === 0) checks[`plan_${key}`] = "MISSING";
    else if (matches.length !== 1) checks[`plan_${key}`] = "INVALID";
    else {
      const price = matches[0]!;
      checks[`plan_${key}`] = price.approved && approvedReference(price.approvalRef)
        && /^plan_[A-Za-z0-9_-]+$/.test(price.razorpayPlanId) && price.amountMinor > 0 ? "VALID" : "MISSING";
    }
    return checkKey;
  });
  if (new Set(planIds).size !== planIds.length) {
    for (const variant of requiredVariants) {
      const key = `plan_${variant.key.toLowerCase()}`;
      if (checks[key] === "VALID") checks[key] = "INVALID";
    }
  }
  const mappingStatuses = variantCheckKeys.map((key) => checks[key]!);
  const mappingStatus: PreflightStatus = !policyValid ? "INVALID"
    : mappingStatuses.includes("INVALID") ? "INVALID"
      : mappingStatuses.every((status) => status === "VALID") && policy.prices.length === requiredVariants.length ? "VALID" : "MISSING";
  checks.sixPlanMappings = mappingStatus;
  checks.billingIntervalsApproval = approvalStatus(policy.intervals.approved, policy.intervals.decisionRef);
  checks.subscriptionTermApproval = approvalStatus(policy.subscriptionTerm.approved, policy.subscriptionTerm.decisionRef);
  checks.trialApproval = approvalStatus(policy.trial.approved, policy.trial.decisionRef);
  checks.renewalRecoveryApproval = approvalStatus(policy.renewal.approved, policy.renewal.decisionRef);
  checks.cancellationApproval = approvalStatus(policy.cancellation.approved, policy.cancellation.decisionRef);
  checks.taxApproval = approvalStatus(policy.tax.approved, policy.tax.decisionRef);
  // Current provider path charges only the plan amount and has no authoritative
  // GST invoice implementation, so additional-tax checkout cannot be released.
  checks.subscriptionTaxCollection = "MISSING";
  checks.invoiceApproval = approvalStatus(policy.invoice.approved, policy.invoice.decisionRef);
  checks.planChangeApproval = approvalStatus(policy.planChanges.approved, policy.planChanges.decisionRef);
  checks.entitlementActivationApproval = approvalStatus(policy.entitlementActivation.approved, policy.entitlementActivation.decisionRef);
  checks.enterpriseSelfServiceApproval = approvalStatus(policy.enterpriseSelfService.approved, policy.enterpriseSelfService.decisionRef);
  const policyReady = policyValid && mappingStatus === "VALID"
    && commercialPolicyBlockers(policy).length === 0 && planChangePolicyBlockers(policy).length === 0
    && entitlementActivationPolicyBlockers(policy).length === 0;
  checks.commercialPolicy = policyReady ? "VALID" : "MISSING";
  const testGateReady = checks.razorpayTestMode === "VALID" && checks.testModeApproval === "VALID"
    && env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED === "true";
  checks.checkoutPolicyAndProviderGate = policyReady && testGateReady
    && env.BILLING_ENTITLEMENT_BRIDGE_ENABLED === "true" ? "VALID" : "MISSING";
  checks.cancellationPolicyAndProviderGate = cancellationPolicyBlockers(policy).length === 0 && testGateReady ? "VALID" : "MISSING";
  checks.webhookSigning = razorpay?.webhookSecrets.length && env.BILLING_RAZORPAY_WEBHOOK_ENABLED === "true"
    && env.BILLING_RAZORPAY_TEST_APPROVED === "true" && isRazorpayTestMode(env) ? "VALID" : "MISSING";

  try {
    const worker = readEmailOutboxWorkerConfig(env);
    checks.emailWorkerApprovalAndConfig = worker.enabled ? "VALID" : "DISABLED";
  } catch { checks.emailWorkerApprovalAndConfig = "MISSING"; }

  const record = evidence && typeof evidence === "object" ? evidence as Record<string, unknown> : {};
  const backup = record.backup && typeof record.backup === "object" ? record.backup as Record<string, unknown> : {};
  const migration = record.migration && typeof record.migration === "object" ? record.migration as Record<string, unknown> : {};
  const deployment = record.deployment && typeof record.deployment === "object" ? record.deployment as Record<string, unknown> : {};
  checks.backupRestoreEvidence = approvedReference(typeof backup.approvalRef === "string" ? backup.approvalRef : undefined)
    && backup.artifactAvailable === true && backup.integrityVerified === true && backup.isolatedRestoreVerified === true ? "VALID" : "MISSING";
  checks.databaseMigrationEvidence = approvedReference(typeof migration.approvalRef === "string" ? migration.approvalRef : undefined)
    && migration.targetIdentityVerified === true && migration.ledgerComplete === true
    && migration.driftReviewed === true && migration.pendingReviewed === true ? "VALID" : "MISSING";
  const deploymentKeys = ["hostAuthorized", "dockerComposeValidated", "nginxValidated", "tlsValid", "firewallReviewed", "healthChecksVerified", "workerStartupVerified", "monitoringVerified", "rollbackVerified"];
  checks.deploymentHostAndMonitoringEvidence = nonEmpty(typeof deployment.approvalRef === "string" ? deployment.approvalRef : undefined)
    && deploymentKeys.every((key) => deployment[key] === true) ? "VALID" : "MISSING";
  const providerEvidence = record.provider && typeof record.provider === "object" ? record.provider as Record<string, unknown> : {};
  checks.providerPlanIdExistenceEvidence = providerEvidence.planIdsVerified === true
    && approvedReference(typeof providerEvidence.approvalRef === "string" ? providerEvidence.approvalRef : undefined) ? "VALID" : "MISSING";
  return { ready: Object.values(checks).every((status) => status === "VALID"), checks };
}
