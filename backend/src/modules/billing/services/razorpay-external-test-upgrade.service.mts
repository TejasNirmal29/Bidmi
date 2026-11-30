import type { Pool } from "pg";
import { RazorpayHttpProvider } from "../providers/razorpay/razorpay-provider.mts";
import { RazorpayReplacementUpgradeProvider } from "../providers/razorpay/razorpay-replacement-upgrade-provider.mts";
import { SyntheticUpgradeError, SyntheticUpgradeVerticalSliceService } from "./synthetic-upgrade-vertical-slice.service.mts";

export const EXTERNAL_TEST_SUBSCRIPTION_AUTH_TOKEN_ALLOWANCE_MINOR = 500;

export type ExternalTestExperimentManifest = {
  manifestRef: string;
  merchantId: string;
  expiresAt: Date;
  allowedOrganizationIds: string[];
  allowedPlanIds: string[];
  maxSubscriptions: number;
  maxAuthorizations: number;
  maxOrders: number;
  maxExposureMinor: number;
};

export type ExternalTestGateResult =
  | { enabled: true; manifest: ExternalTestExperimentManifest }
  | { enabled: false; reason: string };

/**
 * Evaluates all 10 mandatory gates for external Razorpay Test Mode execution.
 * A `rzp_test_*` key prefix or ordinary Test Checkout flag alone never authorizes execution.
 */
export function evaluateExternalTestExperimentGates(env: NodeJS.ProcessEnv = process.env): ExternalTestGateResult {
  if (env.NODE_ENV === "production") return { enabled: false, reason: "PRODUCTION_DISABLED" };
  if (env.BILLING_MODE !== "test") return { enabled: false, reason: "BILLING_MODE_NOT_TEST" };
  if (env.BIDMI_TEST_TARGET_KIND !== "DISPOSABLE_POSTGRES_CLUSTER") return { enabled: false, reason: "NON_DISPOSABLE_DATABASE" };
  if (env.BIDMI_RAZORPAY_EXTERNAL_TEST_EXPERIMENT_ENABLED !== "true") return { enabled: false, reason: "EXTERNAL_EXPERIMENT_DISABLED" };

  const keyId = env.RAZORPAY_KEY_ID ?? "";
  const keySecret = env.RAZORPAY_KEY_SECRET ?? "";
  if (!keyId.startsWith("rzp_test_") || !keySecret.trim()) return { enabled: false, reason: "TEST_KEY_IDENTITY_INVALID" };

  const merchantId = (env.BIDMI_RAZORPAY_EXTERNAL_TEST_MERCHANT_ID ?? "").trim();
  if (!merchantId) return { enabled: false, reason: "MERCHANT_ACCOUNT_UNVERIFIED" };
  const configuredAccountId = (env.RAZORPAY_ACCOUNT_ID ?? "").trim();
  if (configuredAccountId && configuredAccountId !== merchantId) {
    return { enabled: false, reason: "MERCHANT_ACCOUNT_MISMATCH" };
  }

  const manifestRef = (env.BIDMI_RAZORPAY_EXTERNAL_TEST_MANIFEST_REF ?? "").trim();
  if (!manifestRef) return { enabled: false, reason: "MANIFEST_NOT_APPROVED" };

  const expiresRaw = env.BIDMI_RAZORPAY_EXTERNAL_TEST_EXPIRES_AT ?? "";
  const expiresAt = new Date(expiresRaw);
  if (!expiresRaw || !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
    return { enabled: false, reason: "EXPERIMENT_AUTHORIZATION_EXPIRED" };
  }

  const allowedOrganizationIds = (env.BIDMI_RAZORPAY_EXTERNAL_TEST_ORG_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const allowedPlanIds = (env.BIDMI_RAZORPAY_EXTERNAL_TEST_PLAN_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!allowedOrganizationIds.length || !allowedPlanIds.length) {
    return { enabled: false, reason: "ALLOWLIST_EMPTY" };
  }

  const maxSubscriptions = Number(env.BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_SUBSCRIPTIONS ?? 0);
  const maxAuthorizations = Number(env.BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_AUTHORIZATIONS ?? maxSubscriptions);
  const maxOrders = Number(env.BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_ORDERS ?? 0);
  const maxExposureMinor = Number(env.BIDMI_RAZORPAY_EXTERNAL_TEST_MAX_EXPOSURE_MINOR ?? 0);
  if (!Number.isSafeInteger(maxSubscriptions) || maxSubscriptions < 1 ||
    !Number.isSafeInteger(maxAuthorizations) || maxAuthorizations < 1 ||
    !Number.isSafeInteger(maxOrders) || maxOrders < 1 ||
    !Number.isSafeInteger(maxExposureMinor) || maxExposureMinor < 1) {
    return { enabled: false, reason: "EXPOSURE_LIMITS_INVALID" };
  }

  return {
    enabled: true,
    manifest: { manifestRef, merchantId, expiresAt, allowedOrganizationIds, allowedPlanIds, maxSubscriptions, maxAuthorizations, maxOrders, maxExposureMinor },
  };
}

/**
 * Durable PostgreSQL-backed exposure & mutation counter for bounded external Test Mode experiments.
 * Survives backend restarts, concurrent requests, duplicate callbacks, and ambiguous provider responses.
 * Note: Application counters bound outbound API dispatches; they cannot prevent provider-side recurring
 * collections on already-created subscriptions.
 */
export class DurableExternalTestExposureGuard {
  private readonly pool: Pool;
  private readonly env: NodeJS.ProcessEnv;
  private readonly quotes: SyntheticUpgradeVerticalSliceService;

  constructor(pool: Pool, env: NodeJS.ProcessEnv = process.env) {
    this.pool = pool;
    this.env = env;
    this.quotes = new SyntheticUpgradeVerticalSliceService(pool, true);
  }

  async ensureTable(): Promise<void> {
    await this.quotes.assertDisposableDatabase();
    await this.pool.query(`CREATE TABLE IF NOT EXISTS billing_upgrade_external_test_counters (
      manifest_ref TEXT PRIMARY KEY,
      plans_created INTEGER NOT NULL DEFAULT 0,
      subscriptions_created INTEGER NOT NULL DEFAULT 0,
      authorizations_attempted INTEGER NOT NULL DEFAULT 0,
      orders_created INTEGER NOT NULL DEFAULT 0,
      checkouts_attempted INTEGER NOT NULL DEFAULT 0,
      cancellations_created INTEGER NOT NULL DEFAULT 0,
      committed_exposure_minor BIGINT NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
    )`);
    await this.pool.query(`CREATE TABLE IF NOT EXISTS billing_external_test_mutation_intents (
      manifest_ref TEXT NOT NULL,
      operation_kind TEXT NOT NULL,
      idempotency_key TEXT NOT NULL,
      organization_id TEXT NOT NULL,
      plan_id TEXT,
      exposure_minor BIGINT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
      PRIMARY KEY (manifest_ref, operation_kind, idempotency_key)
    )`);
  }

  async reserveSourceSubscription(input: {
    organizationId: string;
    razorpayPlanId: string;
    amountMinor: number;
    idempotencyKey: string;
  }): Promise<ExternalTestExperimentManifest> {
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new SyntheticUpgradeError(400, "INVALID_SUBSCRIPTION_EXPOSURE_AMOUNT");
    }
    return this.reserveMutation({
      organizationId: input.organizationId,
      planId: input.razorpayPlanId,
      kind: "SUBSCRIPTION",
      exposureMinor: input.amountMinor + EXTERNAL_TEST_SUBSCRIPTION_AUTH_TOKEN_ALLOWANCE_MINOR,
      idempotencyKey: input.idempotencyKey,
    });
  }

  async reserveDifferentialOrder(input: {
    organizationId: string;
    amountMinor: number;
    idempotencyKey: string;
  }): Promise<ExternalTestExperimentManifest> {
    if (!Number.isSafeInteger(input.amountMinor) || input.amountMinor <= 0) {
      throw new SyntheticUpgradeError(400, "INVALID_DIFFERENTIAL_ORDER_EXPOSURE_AMOUNT");
    }
    return this.reserveMutation({
      organizationId: input.organizationId,
      kind: "ORDER",
      exposureMinor: input.amountMinor,
      idempotencyKey: input.idempotencyKey,
    });
  }

  /** Record that the persisted differential Order was handed to hosted Checkout. */
  async recordCheckoutAttempt(input: {
    organizationId: string;
    idempotencyKey: string;
  }): Promise<ExternalTestExperimentManifest> {
    return this.reserveMutation({
      organizationId: input.organizationId,
      kind: "CHECKOUT",
      exposureMinor: 0,
      idempotencyKey: input.idempotencyKey,
    });
  }

  /** Reserve one application-dispatched cancellation before its provider POST. */
  async reserveCancellationAttempt(input: {
    organizationId: string;
    idempotencyKey: string;
  }): Promise<ExternalTestExperimentManifest> {
    return this.reserveMutation({
      organizationId: input.organizationId,
      kind: "CANCELLATION",
      exposureMinor: 0,
      idempotencyKey: input.idempotencyKey,
    });
  }

  async reserveMutation(input: {
    organizationId: string;
    planId?: string;
    kind: "SUBSCRIPTION" | "ORDER" | "CHECKOUT" | "CANCELLATION";
    exposureMinor: number;
    idempotencyKey: string;
  }): Promise<ExternalTestExperimentManifest> {
    if (!input.idempotencyKey?.trim()) throw new SyntheticUpgradeError(400, "EXPERIMENT_IDEMPOTENCY_KEY_REQUIRED");
    if (!Number.isSafeInteger(input.exposureMinor) || input.exposureMinor < 0) {
      throw new SyntheticUpgradeError(400, "INVALID_EXPERIMENT_EXPOSURE_AMOUNT");
    }
    const gate = evaluateExternalTestExperimentGates(this.env);
    if (!gate.enabled) throw new SyntheticUpgradeError(404, `EXTERNAL_TEST_EXPERIMENT_BLOCKED:${gate.reason}`);
    const { manifest } = gate;
    if (!manifest.allowedOrganizationIds.includes(input.organizationId)) {
      throw new SyntheticUpgradeError(403, "ORGANIZATION_NOT_ALLOWLISTED_FOR_EXPERIMENT");
    }
    if (input.planId && !manifest.allowedPlanIds.includes(input.planId)) {
      throw new SyntheticUpgradeError(403, "PLAN_NOT_ALLOWLISTED_FOR_EXPERIMENT");
    }

    await this.ensureTable();
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
      await client.query(`INSERT INTO billing_upgrade_external_test_counters (manifest_ref) VALUES ($1) ON CONFLICT (manifest_ref) DO NOTHING`, [manifest.manifestRef]);
      const row = await client.query<{ subscriptions_created: number; authorizations_attempted: number; orders_created: number; checkouts_attempted: number; cancellations_created: number; committed_exposure_minor: string }>(
        `SELECT subscriptions_created, authorizations_attempted, orders_created, checkouts_attempted, cancellations_created, committed_exposure_minor::text FROM billing_upgrade_external_test_counters WHERE manifest_ref=$1 FOR UPDATE`,
        [manifest.manifestRef],
      );
      const current = row.rows[0]!;
      // Serialize first on the manifest counter row, then check the idempotency
      // intent. Concurrent duplicate callbacks now observe the winner's
      // committed intent instead of racing into a uniqueness failure.
      const existingIntent = await client.query<{ organization_id: string; plan_id: string | null; exposure_minor: string }>(
        `SELECT organization_id, plan_id, exposure_minor::text FROM billing_external_test_mutation_intents
         WHERE manifest_ref=$1 AND operation_kind=$2 AND idempotency_key=$3`,
        [manifest.manifestRef, input.kind, input.idempotencyKey.trim()],
      );
      if (existingIntent.rows.length > 0) {
        const prev = existingIntent.rows[0]!;
        if (prev.organization_id !== input.organizationId || (prev.plan_id ?? null) !== (input.planId ?? null) || Number(prev.exposure_minor) !== input.exposureMinor) {
          throw new SyntheticUpgradeError(409, "EXPERIMENT_IDEMPOTENCY_CONFLICT");
        }
        await client.query("COMMIT");
        return manifest;
      }
      const nextSubs = current.subscriptions_created + (input.kind === "SUBSCRIPTION" ? 1 : 0);
      const nextAuths = current.authorizations_attempted + (input.kind === "SUBSCRIPTION" ? 1 : 0);
      const nextOrders = current.orders_created + (input.kind === "ORDER" ? 1 : 0);
      const nextCheckouts = current.checkouts_attempted + (input.kind === "CHECKOUT" ? 1 : 0);
      const nextCancellations = current.cancellations_created + (input.kind === "CANCELLATION" ? 1 : 0);
      const nextExposure = Number(current.committed_exposure_minor) + input.exposureMinor;

      if (nextSubs > manifest.maxSubscriptions) throw new SyntheticUpgradeError(409, "EXPERIMENT_MAX_SUBSCRIPTIONS_EXCEEDED");
      if (nextAuths > manifest.maxAuthorizations) throw new SyntheticUpgradeError(409, "EXPERIMENT_MAX_AUTHORIZATIONS_EXCEEDED");
      if (nextOrders > manifest.maxOrders) throw new SyntheticUpgradeError(409, "EXPERIMENT_MAX_ORDERS_EXCEEDED");
      // One checkout handoff per authorized Order and at most one source
      // cancellation per experiment subscription. Retries reuse the same key.
      if (nextCheckouts > manifest.maxOrders) throw new SyntheticUpgradeError(409, "EXPERIMENT_MAX_CHECKOUTS_EXCEEDED");
      if (nextCancellations > manifest.maxSubscriptions) throw new SyntheticUpgradeError(409, "EXPERIMENT_MAX_CANCELLATIONS_EXCEEDED");
      if (nextExposure > manifest.maxExposureMinor) throw new SyntheticUpgradeError(409, "EXPERIMENT_MAX_EXPOSURE_EXCEEDED");

      await client.query(
        `INSERT INTO billing_external_test_mutation_intents (manifest_ref, operation_kind, idempotency_key, organization_id, plan_id, exposure_minor)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [manifest.manifestRef, input.kind, input.idempotencyKey.trim(), input.organizationId, input.planId ?? null, input.exposureMinor],
      );

      await client.query(
        `UPDATE billing_upgrade_external_test_counters SET subscriptions_created=$2, authorizations_attempted=$3, orders_created=$4,
           checkouts_attempted=$5, cancellations_created=$6, committed_exposure_minor=$7, updated_at=clock_timestamp() WHERE manifest_ref=$1`,
        [manifest.manifestRef, nextSubs, nextAuths, nextOrders, nextCheckouts, nextCancellations, nextExposure],
      );
      await client.query("COMMIT");
      return manifest;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

/**
 * Composes the external Razorpay Test Mode provider pair (`RazorpayHttpProvider` +
 * `RazorpayReplacementUpgradeProvider`) only when all 10 experiment gates pass.
 */
export function createExternalTestRazorpayUpgradeProvider(env: NodeJS.ProcessEnv = process.env): RazorpayReplacementUpgradeProvider | null {
  const gate = evaluateExternalTestExperimentGates(env);
  if (!gate.enabled) return null;
  const httpProvider = new RazorpayHttpProvider({
    billingMode: "test",
    mode: "razorpay_test",
    enabled: true,
    liveAuthorized: false,
    keyId: env.RAZORPAY_KEY_ID!,
    keySecret: env.RAZORPAY_KEY_SECRET!,
    webhookSecrets: [env.RAZORPAY_WEBHOOK_SECRET ?? ""].filter(Boolean),
  });
  return new RazorpayReplacementUpgradeProvider(httpProvider, env.RAZORPAY_KEY_SECRET!, env.RAZORPAY_KEY_ID!, true);
}
