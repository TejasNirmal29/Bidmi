import type { Pool, PoolClient } from "pg";
import { createHash } from "node:crypto";
import { readCommercialPolicy } from "../domain/commercial-policy-runtime.mts";
import { PENDING_COMMERCIAL_POLICY, commercialPolicyBlockers, entitlementActivationPolicyBlockers } from "../domain/commercial-policy.mts";
import { isRazorpayTestMode, readRazorpayConfig } from "../providers/razorpay/config.mts";
import { planMappingBlockers, REQUIRED_PLAN_MAPPINGS } from "../domain/required-plan-mappings.mts";

export const CONTROL_ENTITY = "RazorpayTestCheckoutControl";
const ENABLE_ACTION = "PlatformBilling.RazorpayTestCheckoutEnabled";
const DISABLE_ACTION = "PlatformBilling.RazorpayTestCheckoutDisabled";

export function billingEnvironmentScope(env: NodeJS.ProcessEnv = process.env): string | null {
  const value = env.BILLING_CONTROL_ENVIRONMENT?.trim().toLowerCase();
  return value && /^[a-z0-9][a-z0-9_-]{1,63}$/.test(value) ? value : null;
}

export async function readTestCheckoutControl(database: Pool | PoolClient, env: NodeJS.ProcessEnv = process.env) {
  const scope = billingEnvironmentScope(env);
  if (!scope) return { environment: null, enabled: false, approvalRef: null, changedAt: null, changedBy: null };
  const result = await database.query(`SELECT action, "changePayload", "occurredAt", "performedByUserId"
    FROM audit_logs WHERE "organizationId" IS NULL AND "entityType"=$1 AND "entityId"=$2
      AND action IN ($3,$4) ORDER BY "occurredAt" DESC,id DESC LIMIT 1`,
  [CONTROL_ENTITY, scope, ENABLE_ACTION, DISABLE_ACTION]);
  const row = result.rows[0];
  return {
    environment: scope,
    enabled: row?.action === ENABLE_ACTION,
    approvalRef: row?.action === ENABLE_ACTION ? (row.changePayload?.approvalRef ?? null) : null,
    changedAt: row?.occurredAt ?? null,
    changedBy: row?.performedByUserId ?? null,
  };
}

export async function writeTestCheckoutControl(input: {
  database: Pool;
  env?: NodeJS.ProcessEnv;
  enabled: boolean;
  approvalRef?: string;
  operatorId: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const scope = billingEnvironmentScope(input.env);
  if (!scope) throw new Error("BILLING_CONTROL_ENVIRONMENT must identify this deployment before test checkout can be changed");
  const client = await input.database.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`bidmi-razorpay-test-checkout:${scope}`]);
    await client.query(`INSERT INTO audit_logs
      (id,"organizationId","entityType","entityId",action,"performedByUserId",description,"changePayload","ipAddress","userAgent","occurredAt")
      VALUES (gen_random_uuid()::text,NULL,$1,$2,$3,$4,$5,$6::jsonb,$7,$8,now())`, [
      CONTROL_ENTITY,
      scope,
      input.enabled ? ENABLE_ACTION : DISABLE_ACTION,
      input.operatorId,
      input.enabled ? "Platform administrator enabled environment-scoped Razorpay Test Mode checkout" : "Platform administrator disabled new Razorpay Test Mode checkout",
      JSON.stringify({ environment: scope, approvalRef: input.enabled ? input.approvalRef : null }),
      input.ipAddress ?? null,
      input.userAgent?.slice(0, 500) ?? null,
    ]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return readTestCheckoutControl(input.database, input.env);
}

export async function testCheckoutConfiguration(database: Pool, env: NodeJS.ProcessEnv = process.env) {
  const state = await readTestCheckoutControl(database, env);
  const blockers: string[] = [];
  const config = (() => { try { return readRazorpayConfig(env); } catch { return null; } })();
  let policy = PENDING_COMMERCIAL_POLICY;
  try { policy = readCommercialPolicy(env); } catch { /* fail closed below */ }
  const scope = state.environment;
  if (!scope) blockers.push("BILLING_CONTROL_ENVIRONMENT must be set to a deployment-specific value");
  if (!isRazorpayTestMode(env) || config?.mode !== "razorpay_test") blockers.push("Razorpay Test Mode must be selected; Live Mode is not supported by this control");
  if (env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED !== "true") blockers.push("BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED is not true");
  if (env.BILLING_LIVE_MODE_AUTHORIZED === "true" || config?.mode === "razorpay_live") blockers.push("Live Mode authorization must remain disabled");
  if (!config?.enabled || !config.keyId?.startsWith("rzp_test_") || !config.keySecret) blockers.push("Test Mode Key ID and secret are missing or structurally invalid");
  if (!config?.webhookSecrets.length) blockers.push("Razorpay webhook secret is not configured");
  if (env.BILLING_RAZORPAY_WEBHOOK_ENABLED !== "true") blockers.push("Approved Razorpay webhook ingress is not enabled");
  if (env.BILLING_RAZORPAY_WEBHOOK_HTTPS_VERIFIED !== "true" || !env.BILLING_RAZORPAY_WEBHOOK_HTTPS_APPROVAL_REF?.trim()) blockers.push("Webhook HTTPS ownership and routing evidence is missing");
  if (env.BILLING_RAZORPAY_TEST_APPROVED !== "true" || !env.BILLING_RAZORPAY_TEST_APPROVAL_REF?.trim()) blockers.push("Approved Test Mode commercial reference is missing");
  if (!env.BILLING_RAZORPAY_TEST_ACTIVATION_APPROVAL_REF?.trim()) blockers.push("Separate manual Test Mode activation approval reference is missing");
  if (!policy.checkoutEnabled) blockers.push("Commercial policy checkout approval is missing");
  blockers.push(...planMappingBlockers(policy.prices));
  for (const item of commercialPolicyBlockers(policy)) blockers.push(item);
  // The invoice lifecycle exists, but checkout remains blocked until Finance and
  // Tax approve the gross-price collection and authoritative invoice policies.
  blockers.push("Approved subscription GST collection and authoritative tax invoice policies are missing");
  const entitlementBlockers = entitlementActivationPolicyBlockers(policy);
  if (env.BILLING_ENTITLEMENT_BRIDGE_ENABLED !== "true") entitlementBlockers.push("BILLING_ENTITLEMENT_BRIDGE_ENABLED is not true");
  blockers.push(...entitlementBlockers);
  if (env.BILLING_RAZORPAY_TEST_OPERATIONAL_GATES_VERIFIED !== "true" || !env.BILLING_RAZORPAY_TEST_OPERATIONAL_APPROVAL_REF?.trim()) blockers.push("Environment backup, migration, deployment, monitoring and recovery gates lack approved evidence");

  const result = await database.query(`SELECT p.code AS "planCode",pp.interval::text AS interval,pp.currency,pp."amountMinor",pp."razorpayPlanId"
    FROM plan_prices pp JOIN plans p ON p.id=pp."planId"
    WHERE pp."isApproved"=true AND pp."effectiveFrom" IS NOT NULL AND pp."effectiveFrom"<=now()
      AND (pp."effectiveUntil" IS NULL OR pp."effectiveUntil">now()) AND pp."amountMinor" IS NOT NULL`);
  const required = REQUIRED_PLAN_MAPPINGS;
  const mappingStatuses = required.map((key) => {
    const { planCode, interval } = key;
    const rows = result.rows.filter((row) => row.planCode === planCode && row.interval === interval);
    const policyRows = policy.prices.filter((row) => row.planCode === planCode && row.interval === interval && row.approved && row.approvalRef);
    const row = rows[0];
    const policyRow = policyRows[0];
    const idValid = typeof row?.razorpayPlanId === "string" && /^plan_[A-Za-z0-9_-]+$/.test(row.razorpayPlanId);
    const matched = rows.length === 1 && policyRows.length === 1 && idValid && row.razorpayPlanId === policyRow.razorpayPlanId
      && row.amountMinor === policyRow.amountMinor && row.currency === policyRow.currency;
    return {
      key: key.key,
      valid: matched && policyRows.length === 1,
      status: rows.length > 1 || policyRows.length > 1 ? "DUPLICATE" : matched ? "VALID" : rows.length === 0 ? "MISSING" : "INVALID",
      providerPlanId: row?.razorpayPlanId ?? null,
      amountMinor: row?.amountMinor ?? null,
      currency: row?.currency ?? null,
      policyProviderPlanId: policyRow?.razorpayPlanId ?? null,
      policyAmountMinor: policyRow?.amountMinor ?? null,
      policyCurrency: policyRow?.currency ?? null,
    };
  });
  const requiredKeys = new Set(required.map(({ planCode, interval }) => `${planCode}:${interval}`));
  const planIds = result.rows.filter((row) => requiredKeys.has(`${row.planCode}:${row.interval}`) && row.razorpayPlanId).map((row) => row.razorpayPlanId);
  if (new Set(planIds).size !== planIds.length) {
    for (const item of mappingStatuses) if (item.valid) { item.valid = false; item.status = "DUPLICATE_PLAN_ID"; }
  }
  for (const item of mappingStatuses) if (!item.valid) blockers.push(`${item.key} approved database price and policy mapping is ${item.status.toLowerCase()}`);
  for (const interval of ["MONTH", "YEAR"] as const) {
    if (!policy.subscriptionTerm.approved || !policy.subscriptionTerm.decisionRef || policy.subscriptionTerm.cycleCounts[interval] == null) blockers.push(`Approved ${interval.toLowerCase()} subscription cycle count is missing`);
  }
  const verificationFingerprint = createHash("sha256").update(JSON.stringify({
    scope,
    keyId: config?.keyId ?? null,
    activationApprovalRef: env.BILLING_RAZORPAY_TEST_ACTIVATION_APPROVAL_REF?.trim() ?? null,
    prices: required.map((key) => {
      const { planCode, interval } = key;
      const row = result.rows.find((item) => item.planCode === planCode && item.interval === interval);
      const policyRow = policy.prices.find((item) => item.planCode === planCode && item.interval === interval);
      return [key.key, row?.razorpayPlanId ?? null, row?.amountMinor ?? null, row?.currency ?? null, policyRow?.approvalRef ?? null];
    }),
  })).digest("hex");
  const providerEvidence = await database.query(`SELECT "changePayload","occurredAt","performedByUserId" FROM audit_logs WHERE "organizationId" IS NULL
    AND "entityType"='RazorpayTestProviderVerification' AND "entityId"=$1
    AND "changePayload"->>'verified'='true' ORDER BY "occurredAt" DESC,id DESC LIMIT 1`, [scope ?? ""]);
  const evidence = providerEvidence.rows[0]?.changePayload;
  const verifiedVariants = evidence?.verifiedVariants;
  const providerVerified = evidence?.syntheticProviderResponse !== true
    && Array.isArray(verifiedVariants) && REQUIRED_PLAN_MAPPINGS.every((variant) => verifiedVariants.includes(variant.key))
    && evidence?.verificationFingerprint === verificationFingerprint
    && evidence?.approvalRef === env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF?.trim();
  const auditTrail = await database.query(`SELECT action,"performedByUserId","occurredAt","changePayload"
    FROM audit_logs WHERE "organizationId" IS NULL AND "entityType"=$1 AND "entityId"=$2
      AND action IN ($3,$4) ORDER BY "occurredAt" DESC,id DESC LIMIT 20`,
  [CONTROL_ENTITY, scope ?? "", ENABLE_ACTION, DISABLE_ACTION]);
  if (!providerVerified) blockers.push("Independent Razorpay credential and Plan ID verification requires separate external Test Mode authorization");
  const webhookVerified = env.BILLING_RAZORPAY_WEBHOOK_HTTPS_VERIFIED === "true" && Boolean(env.BILLING_RAZORPAY_WEBHOOK_HTTPS_APPROVAL_REF?.trim());
  return {
    ...state,
    auditHistory: auditTrail.rows.map((row) => ({ action: row.action, operatorId: row.performedByUserId, occurredAt: row.occurredAt, approvalRef: row.changePayload?.approvalRef ?? null })),
    provider: {
      mode: config?.mode ?? "disabled",
      credentialsConfigured: Boolean(config?.enabled && config.keyId?.startsWith("rzp_test_") && config.keySecret),
      credentialsStructurallyValid: Boolean(config?.keyId?.startsWith("rzp_test_") && config.keySecret),
      checkoutEnvironmentGateEnabled: env.BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED === "true",
      credentialsIndependentlyVerified: providerVerified,
      credentialsVerifiedAt: providerVerified ? providerEvidence.rows[0]?.occurredAt ?? null : null,
      credentialsVerifiedBy: providerVerified ? providerEvidence.rows[0]?.performedByUserId ?? null : null,
      externalVerificationAuthorized: env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED === "true"
        && Boolean(env.BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF?.trim()),
      webhookSecretConfigured: Boolean(config?.webhookSecrets.length),
      webhookIngressEnabled: env.BILLING_RAZORPAY_WEBHOOK_ENABLED === "true",
      webhookHttpsRoutingVerified: webhookVerified,
    },
    mappings: mappingStatuses,
    verificationFingerprint,
    enableAllowed: blockers.length === 0,
    blockers: [...new Set(blockers)],
  };
}
