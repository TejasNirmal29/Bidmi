import test, { mock } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { APPROVED_TEST_COMMERCIAL_POLICY } from "@/modules/billing/domain/commercial-policy.fixture.mts";

const db = {
  registration: null as any,
  organizationCreates: [] as any[],
  userCreates: [] as any[],
  billingCreates: [] as any[],
  notifications: [] as any[],
  audits: [] as any[],
  updateRegistration: [] as any[],
  upserts: [] as any[],
  emails: [] as any[],
  subscriptionCreates: [] as any[],
  subscriptionHistoryCreates: [] as any[],
  billingAuditCreates: [] as any[],
};
let existingUserRecord: any = null;
let registrationLookupRecord: any = null;
let existingOrganizationRecord: any = null;
let sentVerification: { to: string; name: string; verificationUrl: string; expiresInHours: number } | null = null;

const transaction = {
  emailOutbox: {
    createMany: async ({ data }: any) => { db.emails.push(...data); return { count: data.length }; },
    findUnique: async ({ where }: any) => db.emails.find((row) => row.idempotencyKey === where.idempotencyKey) ?? null,
  },
  customerRegistration: {
    findUnique: async ({ where }: any) => where.tokenHash
      ? (db.registration?.tokenHash === where.tokenHash ? db.registration : null)
      : (db.registration?.organizationSlug === where.organizationSlug ? db.registration : null),
    create: async ({ data }: any) => {
      db.registration = { ...data, id: "registration-test-id" };
      return db.registration;
    },
    update: async ({ data }: any) => {
      db.registration = { ...db.registration, ...data };
      return db.registration;
    },
    updateMany: async (args: any) => {
      db.updateRegistration.push(args);
      db.registration = { ...db.registration, ...args.data };
      return { count: 1 };
    },
  },
  plan: { findFirst: async ({ where }: any) => where.code === "BASIC" ? ({
    id: "plan-basic", maxEmployees: 2, maxSuperAdmins: 1, monthlyBidLimit: 250, maxVendors: null,
    procurementEntitlement: { enabled: true, monthlyRequestLimit: null },
  }) : ({
    id: "plan-onboarding",
    maxVendors: 0, maxSuperAdmins: 0, maxEmployees: 0, storageMb: 0,
    featureVendorPortal: false, featureRfq: false, featureBidSubmission: false,
    featureNegotiations: false, featureBudget: false, featurePurchaseOrders: false,
    featureApprovalWorkflow: false, featureAdvancedAnalytics: false,
    featureEmailNotifications: false, featureReminders: false, featureAuditLogs: false,
    featureRbac: false, featureMfa: false, featureWhiteLabel: false,
  }) },
  trialCatalogEntry: { findFirst: async ({ where }: any) => ({
    id: "trial-catalog-basic-v1", code: where.code, version: where.version, planId: where.planId,
    durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND",
    policyVersion: where.policyVersion, trialDecisionRef: where.trialDecisionRef, entitlementDecisionRef: where.entitlementDecisionRef,
    catalogDecisionRef: where.catalogDecisionRef, decouplingDecisionRef: where.decouplingDecisionRef,
  }) },
  user: {
    findFirst: async () => existingUserRecord,
    create: async (args: any) => { db.userCreates.push(args); return { id: "user-owner" }; },
  },
  organization: {
    findUnique: async ({ where }: any) => where.slug === existingOrganizationRecord?.slug ? existingOrganizationRecord : null,
    create: async (args: any) => { db.organizationCreates.push(args); return { id: "org-new", slug: args.data.slug, name: args.data.name }; },
  },
  billingCustomer: { create: async (args: any) => { db.billingCreates.push(args); return { id: "billing-customer-new" }; } },
  organizationSubscription: { create: async (args: any) => { db.subscriptionCreates.push(args); return { id: "trial-subscription" }; } },
  subscriptionHistory: { create: async (args: any) => { db.subscriptionHistoryCreates.push(args); } },
  billingAuditLog: { create: async (args: any) => { db.billingAuditCreates.push(args); } },
  notification: { create: async (args: any) => { db.notifications.push(args); } },
  auditLog: { create: async (args: any) => { db.audits.push(args); } },
};

mock.module("@/lib/prisma.mts", {
  namedExports: {
    prismaUnscoped: {
      user: { findFirst: async () => existingUserRecord },
      customerRegistration: {
        deleteMany: async () => ({ count: 0 }),
        findUnique: async ({ where }: any) => where.organizationSlug === registrationLookupRecord?.organizationSlug ? registrationLookupRecord : null,
      },
      organization: { findUnique: async ({ where }: any) => where.slug === existingOrganizationRecord?.slug ? existingOrganizationRecord : null },
      $transaction: async (callback: (tx: typeof transaction) => unknown) => callback(transaction),
    },
  },
});
mock.module("@/lib/brcypt.mts", { defaultExport: { hash: async (value: string) => `hash:${value}` } });
mock.module("@/utils/mailer.mts", {
  defaultExport: { sendRegistrationVerificationEmail: async (input: typeof sentVerification) => { sentVerification = input; } },
});
mock.module("@/lib/portalUrl.mts", { namedExports: { resolvePortalOrigin: () => "https://app.example.test" } });

const { CustomerRegistrationService, StartCustomerRegistrationSchema } = await import("./customer-registration.mts");

function validInput() {
  return {
    name: "Test Owner",
    email: " OWNER@EXAMPLE.TEST ",
    password: "StrongPass1!",
    organizationName: "Synthetic Buyer Co",
    organizationSlug: "synthetic-buyer-co",
    companyType: "Manufacturing",
  };
}

test("registration validates strong passwords and canonical organization identifiers", () => {
  const parsed = StartCustomerRegistrationSchema.parse(validInput());
  assert.equal(parsed.email, "owner@example.test");
  assert.equal(parsed.organizationSlug, "synthetic-buyer-co");
  assert.throws(() => StartCustomerRegistrationSchema.parse({ ...validInput(), password: "weak" }));
  assert.throws(() => StartCustomerRegistrationSchema.parse({ ...validInput(), organizationSlug: "-bad-" }));
});

test("email verification creates a billing-locked tenant and owner once", async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalEnabled = process.env.CUSTOMER_REGISTRATION_ENABLED;
  const originalOutboxEnabled = process.env.EMAIL_OUTBOX_ENABLED;
  process.env.NODE_ENV = "test";
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "true";
  try {
    const service = new CustomerRegistrationService();
    await service.start(validInput());
    assert.equal(db.registration.email, "owner@example.test");
    assert.equal(db.registration.passwordHash, "hash:StrongPass1!");
    const email = db.emails.at(-1);
    assert.equal(email.template, "REGISTRATION_VERIFICATION");
    assert.ok(email.payload.verificationUrl.startsWith("https://app.example.test/auth/verify-email#token="));
    const token = new URL(email.payload.verificationUrl).hash.slice("#token=".length);
    assert.equal(db.registration.tokenHash, crypto.createHash("sha256").update(token).digest("hex"));
    assert.equal(db.registration.tokenHash.includes(token), false);

    const result = await service.verify(token);
    assert.equal(result.completed, true);
    assert.equal(result.organizationSlug, "synthetic-buyer-co");
    assert.equal(db.organizationCreates.length, 1);
    assert.equal(db.organizationCreates[0].data.billingEnforced, true);
    assert.equal(db.organizationCreates[0].data.planId, "plan-onboarding");
    assert.equal(db.userCreates[0].data.role, "BUYER");
    assert.equal(db.userCreates[0].data.buyerPermission, "PROCUREMENT_ADMIN");
    assert.equal(db.billingCreates.length, 1);
    assert.equal(db.notifications.length, 1);
    assert.equal(db.audits.length, 1);
    assert.equal(db.registration.consumedAt instanceof Date, true);
    assert.equal(db.registration.passwordHash, "CONSUMED");

    const replay = await service.verify(token);
    assert.equal(replay.completed, true);
    assert.equal(db.organizationCreates.length, 1);
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalNodeEnv;
    if (originalEnabled === undefined) delete process.env.CUSTOMER_REGISTRATION_ENABLED; else process.env.CUSTOMER_REGISTRATION_ENABLED = originalEnabled;
    if (originalOutboxEnabled === undefined) delete process.env.EMAIL_OUTBOX_ENABLED; else process.env.EMAIL_OUTBOX_ENABLED = originalOutboxEnabled;
  }
});

test("an email already used by another account can register a separate organization-scoped Buyer account", async () => {
  const original = {
    nodeEnv: process.env.NODE_ENV,
    enabled: process.env.CUSTOMER_REGISTRATION_ENABLED,
    outbox: process.env.EMAIL_OUTBOX_ENABLED,
    policy: process.env.BILLING_COMMERCIAL_POLICY_JSON,
    existingUserRecord,
  };
  process.env.NODE_ENV = "test";
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "true";
  existingUserRecord = { id: "existing-vendor-or-admin", email: "owner@example.test", role: "VENDOR" };
  const input = { ...validInput(), organizationName: "Second Organization", organizationSlug: "second-organization" };
  const priorOrganizationCount = db.organizationCreates.length;
  const priorUserCount = db.userCreates.length;
  const priorEmailCount = db.emails.length;
  try {
    const service = new CustomerRegistrationService();
    await service.start(input);
    assert.equal(db.emails.length, priorEmailCount + 1);
    assert.equal(db.emails.at(-1)?.recipient, "owner@example.test");
    const token = new URL(db.emails.at(-1)!.payload.verificationUrl).hash.slice("#token=".length);
    const result = await service.verify(token);
    assert.equal(result.completed, true);
    assert.equal(result.organizationSlug, "second-organization");
    assert.equal(db.organizationCreates.length, priorOrganizationCount + 1);
    assert.equal(db.userCreates.length, priorUserCount + 1);
    assert.equal(db.userCreates.at(-1)?.data.email, "owner@example.test");
    assert.equal(db.userCreates.at(-1)?.data.role, "BUYER");
    assert.equal(db.userCreates.at(-1)?.data.organizationId, "org-new");
  } finally {
    existingUserRecord = original.existingUserRecord;
    if (original.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = original.nodeEnv;
    if (original.enabled === undefined) delete process.env.CUSTOMER_REGISTRATION_ENABLED; else process.env.CUSTOMER_REGISTRATION_ENABLED = original.enabled;
    if (original.outbox === undefined) delete process.env.EMAIL_OUTBOX_ENABLED; else process.env.EMAIL_OUTBOX_ENABLED = original.outbox;
  }
});

test("registration resend requires the matching organization portal ID", async () => {
  const original = {
    enabled: process.env.CUSTOMER_REGISTRATION_ENABLED,
    outbox: process.env.EMAIL_OUTBOX_ENABLED,
    record: registrationLookupRecord,
  };
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "true";
  registrationLookupRecord = {
    id: "pending-registration-id", email: "owner@example.test", organizationSlug: "second-organization",
    name: "Test Owner", consumedAt: null,
  };
  const priorEmailCount = db.emails.length;
  const priorUpdateCount = db.updateRegistration.length;
  try {
    const service = new CustomerRegistrationService();
    await service.resend({ email: "owner@example.test", organizationSlug: "wrong-organization" });
    assert.equal(db.emails.length, priorEmailCount);
    assert.equal(db.updateRegistration.length, priorUpdateCount);
    await service.resend({ email: "owner@example.test", organizationSlug: "second-organization" });
    assert.equal(db.emails.length, priorEmailCount + 1);
    assert.equal(db.emails.at(-1)?.recipient, "owner@example.test");
  } finally {
    registrationLookupRecord = original.record;
    if (original.enabled === undefined) delete process.env.CUSTOMER_REGISTRATION_ENABLED;
    else process.env.CUSTOMER_REGISTRATION_ENABLED = original.enabled;
    if (original.outbox === undefined) delete process.env.EMAIL_OUTBOX_ENABLED;
    else process.env.EMAIL_OUTBOX_ENABLED = original.outbox;
  }
});

test("customer registration stays disabled unless the operator explicitly enables it", async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalEnabled = process.env.CUSTOMER_REGISTRATION_ENABLED;
  process.env.NODE_ENV = "test";
  process.env.CUSTOMER_REGISTRATION_ENABLED = "false";
  try {
    await assert.rejects(
      () => new CustomerRegistrationService().start(validInput()),
      (error: any) => error.statusCode === 503,
    );
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalNodeEnv;
    if (originalEnabled === undefined) delete process.env.CUSTOMER_REGISTRATION_ENABLED; else process.env.CUSTOMER_REGISTRATION_ENABLED = originalEnabled;
  }
});

test("customer registration stays disabled when verification email delivery is disabled", async () => {
  const originalEnabled = process.env.CUSTOMER_REGISTRATION_ENABLED;
  const originalOutboxEnabled = process.env.EMAIL_OUTBOX_ENABLED;
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "false";
  try {
    await assert.rejects(
      () => new CustomerRegistrationService().start(validInput()),
      (error: any) => error.statusCode === 503,
    );
  } finally {
    if (originalEnabled === undefined) delete process.env.CUSTOMER_REGISTRATION_ENABLED;
    else process.env.CUSTOMER_REGISTRATION_ENABLED = originalEnabled;
    if (originalOutboxEnabled === undefined) delete process.env.EMAIL_OUTBOX_ENABLED;
    else process.env.EMAIL_OUTBOX_ENABLED = originalOutboxEnabled;
  }
});

test("registration for an existing organization slug is rejected without queuing verification email", async () => {
  const original = {
    nodeEnv: process.env.NODE_ENV,
    enabled: process.env.CUSTOMER_REGISTRATION_ENABLED,
    outbox: process.env.EMAIL_OUTBOX_ENABLED,
    organization: existingOrganizationRecord,
  };
  process.env.NODE_ENV = "test";
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "true";
  existingOrganizationRecord = { id: "existing-org-id", slug: "synthetic-buyer-co" };
  const priorEmails = db.emails.length;
  const priorRegistrations = db.organizationCreates.length;
  try {
    await assert.rejects(
      () => new CustomerRegistrationService().start(validInput()),
      (error: any) => error.statusCode === 409,
    );
    assert.equal(db.emails.length, priorEmails);
    assert.equal(db.organizationCreates.length, priorRegistrations);
  } finally {
    existingOrganizationRecord = original.organization;
    if (original.nodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = original.nodeEnv;
    if (original.enabled === undefined) delete process.env.CUSTOMER_REGISTRATION_ENABLED; else process.env.CUSTOMER_REGISTRATION_ENABLED = original.enabled;
    if (original.outbox === undefined) delete process.env.EMAIL_OUTBOX_ENABLED; else process.env.EMAIL_OUTBOX_ENABLED = original.outbox;
  }
});

test("registration resend fails closed without changing its token or queueing email when delivery is disabled", async () => {
  const original = {
    enabled: process.env.CUSTOMER_REGISTRATION_ENABLED,
    outbox: process.env.EMAIL_OUTBOX_ENABLED,
    record: registrationLookupRecord,
  };
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "false";
  registrationLookupRecord = {
    id: "pending-registration-id", email: "owner@example.test", organizationSlug: "second-organization",
    name: "Test Owner", tokenHash: "original-token-hash", consumedAt: null,
  };
  const priorEmails = db.emails.length;
  const priorUpdates = db.updateRegistration.length;
  try {
    await assert.rejects(
      () => new CustomerRegistrationService().resend({ email: "owner@example.test", organizationSlug: "second-organization" }),
      (error: any) => error.statusCode === 503,
    );
    assert.equal(db.emails.length, priorEmails);
    assert.equal(db.updateRegistration.length, priorUpdates);
    assert.equal(registrationLookupRecord.tokenHash, "original-token-hash");
  } finally {
    registrationLookupRecord = original.record;
    if (original.enabled === undefined) delete process.env.CUSTOMER_REGISTRATION_ENABLED; else process.env.CUSTOMER_REGISTRATION_ENABLED = original.enabled;
    if (original.outbox === undefined) delete process.env.EMAIL_OUTBOX_ENABLED; else process.env.EMAIL_OUTBOX_ENABLED = original.outbox;
  }
});

test("expired verification tokens cannot replay even after completion", async () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalEnabled = process.env.CUSTOMER_REGISTRATION_ENABLED;
  const originalOutboxEnabled = process.env.EMAIL_OUTBOX_ENABLED;
  const originalRegistration = db.registration;
  const token = "c".repeat(64);
  process.env.NODE_ENV = "test";
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "true";
  db.registration = {
    tokenHash: crypto.createHash("sha256").update(token).digest("hex"),
    expiresAt: new Date(0),
    consumedAt: new Date(1),
    organizationSlug: "synthetic-buyer-co",
  };
  try {
    await assert.rejects(
      () => new CustomerRegistrationService().verify(token),
      (error: any) => error.statusCode === 400,
    );
  } finally {
    db.registration = originalRegistration;
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalNodeEnv;
    if (originalEnabled === undefined) delete process.env.CUSTOMER_REGISTRATION_ENABLED; else process.env.CUSTOMER_REGISTRATION_ENABLED = originalEnabled;
    if (originalOutboxEnabled === undefined) delete process.env.EMAIL_OUTBOX_ENABLED; else process.env.EMAIL_OUTBOX_ENABLED = originalOutboxEnabled;
  }
});

test("approved versioned policy atomically enrolls a verified organization in a 30-day BASIC trial", async () => {
  const original = {
    nodeEnv: process.env.NODE_ENV,
    enabled: process.env.CUSTOMER_REGISTRATION_ENABLED,
    outbox: process.env.EMAIL_OUTBOX_ENABLED,
    policy: process.env.BILLING_COMMERCIAL_POLICY_JSON,
    bridge: process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED,
    catalogEnabled: process.env.BILLING_TRIAL_CATALOG_ENABLED,
    registration: db.registration,
  };
  const token = "d".repeat(64);
  process.env.NODE_ENV = "test";
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "true";
  process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED = "true";
  const policy = structuredClone(APPROVED_TEST_COMMERCIAL_POLICY);
  policy.checkoutEnabled = false;
  policy.prices = [];
  policy.trial = { ...policy.trial, approved: true, decisionRef: "unit-fixture", policyVersion: "basic-30-day-v1", enabled: true, durationDays: 30, perOrganizationLimit: 1, paymentMethodRequired: false, postExpiryBehavior: "SUSPEND" };
  policy.entitlementActivation = { approved: true, decisionRef: "unit-fixture", enabled: true };
  policy.trialCatalog = { approved: true, decisionRef: "unit-catalog", enabled: true, code: "BASIC_FREE_TRIAL", version: 1, planCode: "BASIC", decoupledFromPaidPricing: true, decouplingDecisionRef: "unit-decoupling" };
  process.env.BILLING_COMMERCIAL_POLICY_JSON = JSON.stringify(policy);
  process.env.BILLING_TRIAL_CATALOG_ENABLED = "true";
  db.registration = {
    id: "registration-trial-test", email: "trial-owner@example.test", name: "Trial Owner", passwordHash: "hash:StrongPass1!",
    organizationName: "Trial Organization", organizationSlug: "trial-organization", companyType: null,
    tokenHash: crypto.createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 60_000), consumedAt: null,
  };
  try {
    const result = await new CustomerRegistrationService().verify(token);
    assert.equal(result.trialStarted, true);
    assert.equal(result.trialPolicyVersion, "basic-30-day-v1");
    assert.ok(result.trialEndsAt);
    assert.equal(db.organizationCreates.at(-1)?.data.planId, "plan-basic");
    const created = db.subscriptionCreates.at(-1)?.data;
    assert.equal(created.status, "TRIALING");
    assert.equal(created.planPriceId, undefined);
    assert.equal(created.trialCatalogEntryId, "trial-catalog-basic-v1");
    assert.equal(created.currentPeriodEnd.getTime() - created.currentPeriodStart.getTime(), 30 * 86_400_000);
    assert.equal(db.billingAuditCreates.at(-1)?.data.details.policyVersion, "basic-30-day-v1");
    const welcome = db.emails.at(-1);
    assert.equal(welcome.template, "BASIC_TRIAL_WELCOME");
    assert.equal(welcome.idempotencyKey, "basic-trial-welcome:trial-subscription");
    assert.equal(welcome.payload.trialStartsAt, created.currentPeriodStart.toISOString());
    assert.equal(welcome.payload.trialEndsAt, created.trialEndsAt.toISOString());
    assert.equal(welcome.payload.durationDays, 30);
    assert.equal(welcome.payload.employeeLimit, 2);
    assert.equal(welcome.payload.administratorLimit, 1);
    assert.equal(welcome.payload.monthlyRfqLimit, 250);
    assert.equal(welcome.payload.paymentMethodRequired, false);
    assert.equal(welcome.payload.automaticCharge, false);
    const outboxRowsBeforeReplay = db.emails.length;
    await new CustomerRegistrationService().verify(token);
    assert.equal(db.emails.length, outboxRowsBeforeReplay, "repeated verification must not duplicate the welcome email");
  } finally {
    process.env.NODE_ENV = original.nodeEnv ?? "";
    process.env.CUSTOMER_REGISTRATION_ENABLED = original.enabled ?? "";
    process.env.EMAIL_OUTBOX_ENABLED = original.outbox ?? "";
    process.env.BILLING_COMMERCIAL_POLICY_JSON = original.policy ?? "";
    process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED = original.bridge ?? "";
    process.env.BILLING_TRIAL_CATALOG_ENABLED = original.catalogEnabled ?? "";
    db.registration = original.registration;
  }
});

test("verified registration reports and audits disabled trial activation without claiming access", async () => {
  const original = {
    nodeEnv: process.env.NODE_ENV,
    enabled: process.env.CUSTOMER_REGISTRATION_ENABLED,
    outbox: process.env.EMAIL_OUTBOX_ENABLED,
    policy: process.env.BILLING_COMMERCIAL_POLICY_JSON,
    catalogEnabled: process.env.BILLING_TRIAL_CATALOG_ENABLED,
    trialBridge: process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED,
    registration: db.registration,
  };
  const token = "e".repeat(64);
  process.env.NODE_ENV = "test";
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "true";
  process.env.BILLING_TRIAL_CATALOG_ENABLED = "false";
  process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED = "false";
  delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
  const subscriptionCount = db.subscriptionCreates.length;
  db.registration = {
    id: "registration-trial-disabled-test", email: "trial-disabled@example.test", name: "Trial Owner", passwordHash: "hash:StrongPass1!",
    organizationName: "Trial Disabled Organization", organizationSlug: "trial-disabled-organization", companyType: null,
    tokenHash: crypto.createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 60_000), consumedAt: null,
  };
  try {
    const result = await new CustomerRegistrationService().verify(token);
    assert.equal(result.trialStarted, false);
    assert.equal(result.trialActivationState, "TRIAL_POLICY_DISABLED");
    assert.match(result.trialActivationReason ?? "", /disabled by runtime configuration/);
    const diagnostic = db.billingAuditCreates.at(-1)?.data;
    assert.equal(diagnostic?.action, "TRIAL_ACTIVATION_UNAVAILABLE");
    assert.equal(diagnostic?.details.outcome, "TRIAL_POLICY_DISABLED");
    const activationNotice = db.emails.at(-1);
    assert.equal(activationNotice.template, "ACCOUNT_ACTIVATED");
    assert.equal(activationNotice.payload.organizationName, "Trial Disabled Organization");
    assert.equal(activationNotice.payload.trialEndsAt, undefined, "account activation must not falsely claim trial dates");
    assert.equal(db.subscriptionCreates.length, subscriptionCount);
  } finally {
    process.env.NODE_ENV = original.nodeEnv ?? "";
    process.env.CUSTOMER_REGISTRATION_ENABLED = original.enabled ?? "";
    process.env.EMAIL_OUTBOX_ENABLED = original.outbox ?? "";
    process.env.BILLING_TRIAL_CATALOG_ENABLED = original.catalogEnabled ?? "";
    process.env.BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED = original.trialBridge ?? "";
    if (original.policy === undefined) delete process.env.BILLING_COMMERCIAL_POLICY_JSON;
    else process.env.BILLING_COMMERCIAL_POLICY_JSON = original.policy;
    db.registration = original.registration;
  }
});
