import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { prismaUnscoped as prisma, shutdownDb } from "@/lib/prisma.mts";

test("organization PO self-approval policy is tenant-scoped, audited, and enforced by the approval API", async (t) => {
  assert.equal(process.env.BIDMI_TEST_TARGET_KIND, "DISPOSABLE_POSTGRES_CLUSTER");
  assert.equal(process.env.BILLING_TEST_DATABASE_URL, process.env.DATABASE_URL);
  const databaseIdentity = await prisma.$queryRaw<Array<{
    databaseName: string;
    serverPort: number;
    systemIdentifier: string;
    instanceId: string | null;
  }>>`
    SELECT current_database() AS "databaseName",
           inet_server_port() AS "serverPort",
           (SELECT system_identifier::text FROM pg_control_system()) AS "systemIdentifier",
           current_setting('bidmi.test_instance', true) AS "instanceId"
  `;
  assert.equal(databaseIdentity[0]?.databaseName, process.env.BIDMI_TEST_EXPECTED_DATABASE);
  assert.equal(databaseIdentity[0]?.serverPort, Number(process.env.BIDMI_TEST_EXPECTED_PORT));
  assert.equal(databaseIdentity[0]?.systemIdentifier, process.env.BIDMI_TEST_EXPECTED_SYSTEM_ID);
  assert.equal(databaseIdentity[0]?.instanceId, process.env.BIDMI_TEST_INSTANCE_ID);
  const now = new Date();
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const planNames = [
    "BASIC_TRIAL", "BASIC_MONTHLY", "BASIC_YEARLY", "BUSINESS_MONTHLY",
    "BUSINESS_YEARLY", "ENTERPRISE_MONTHLY", "ENTERPRISE_YEARLY",
  ];
  const plans = await Promise.all(planNames.map((name) => prisma.plan.create({
    data: {
      code: `PO_SELF_${name}_${suffix}`,
      name: `PO self-approval ${name} fixture`,
      featurePurchaseOrders: true,
      featureApprovalWorkflow: true,
    },
  })));
  const plan = plans[0];
  const organization = await prisma.organization.create({
    data: {
      name: "PO self-approval test organization",
      slug: `po-self-${suffix}`,
      planId: plan.id,
      poRequireApproval: true,
      poApprovalThreshold: 1000,
    },
  });
  const foreignOrganization = await prisma.organization.create({
    data: { name: "Foreign PO approval organization", slug: `po-foreign-${suffix}`, planId: plan.id },
  });
  const createUser = (label: string, orgId: string, permission: "PROCUREMENT_ADMIN" | "PROCUREMENT_STAFF") =>
    prisma.user.create({
      data: {
        email: `${label}-${suffix}@example.invalid`,
        name: label,
        passwordHash: "synthetic-test-only-hash",
        role: "BUYER",
        buyerPermission: permission,
        organizationId: orgId,
      },
    });
  const [creator, independentApprover, employee, foreignAdmin] = await Promise.all([
    createUser("Creator Admin", organization.id, "PROCUREMENT_ADMIN"),
    createUser("Independent Admin", organization.id, "PROCUREMENT_ADMIN"),
    createUser("Buyer Employee", organization.id, "PROCUREMENT_STAFF"),
    createUser("Foreign Admin", foreignOrganization.id, "PROCUREMENT_ADMIN"),
  ]);
  const vendor = await prisma.vendor.create({
    data: {
      vendorCode: `V-${suffix}`,
      organizationId: organization.id,
      tradingName: "Synthetic PO Vendor",
      primaryEmail: `vendor-${suffix}@example.invalid`,
      gstNumber: "29ABCDE1234F1Z5",
      status: "ACTIVE",
    },
  });

  process.env.JWT_SECRET ??= `${randomUUID().replaceAll("-", "")}${randomUUID().replaceAll("-", "")}`;
  const express = (await import("express")).default;
  const bidRouter = (await import("@/modules/bid/router.mts")).default;
  const { globalErrorHandler } = await import("@/middlewares/error.middleware.mts");
  const JWTService = (await import("@/lib/jwt.mts")).default;
  const app = express();
  app.use(express.json());
  app.use("/api/v1/bid", bidRouter);
  app.use(globalErrorHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await shutdownDb();
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");

  const tokenFor = (
    user: typeof creator,
    claims: { superAdminLevel?: string | null } = {},
  ) => JWTService.signAccessToken({
    sub: user.id,
    email: user.email,
    name: user.name,
    actorType: "BUYER",
    tokenVersion: user.tokenVersion,
    role: user.role,
    buyerPermission: user.buyerPermission,
    isSystemAdmin: user.buyerPermission === "PROCUREMENT_ADMIN",
    superAdminLevel: Object.hasOwn(claims, "superAdminLevel")
      ? claims.superAdminLevel
      : (user.buyerPermission === "PROCUREMENT_ADMIN" ? "PROCUREMENT_ADMIN" : null),
    sessionId: randomUUID(),
    organizationId: user.organizationId,
    planCode: plan.code,
    features: null,
  });
  const request = async (
    user: typeof creator,
    path: string,
    method = "GET",
    body?: unknown,
    claims: { superAdminLevel?: string | null } = {},
  ) => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/v1/bid${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${tokenFor(user, claims)}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, payload: await response.json() as { success: boolean; data?: any; message?: string } };
  };

  const createPo = async (label: string, submitterId: string, status: "DRAFT" | "PENDING_APPROVAL") => prisma.purchaseOrder.create({
    data: {
      poCode: `${label}-${suffix}`,
      organizationId: organization.id,
      vendorId: vendor.id,
      origin: "LIVE",
      currency: "INR",
      subtotalAmount: 1000,
      totalGstAmount: 180,
      netPayableAmount: 1180,
      paymentTerms: "Net 30",
      termsAndConditions: "Synthetic test terms",
      billingAddress: "1 Test Road, Bengaluru, Karnataka 560001",
      expectedDeliveryDate: new Date(now.getTime() + 30 * 86_400_000),
      status,
      submittedAt: status === "PENDING_APPROVAL" ? now : null,
      submittedByUserId: status === "PENDING_APPROVAL" ? submitterId : null,
      lineItems: {
        create: [{
          itemName: "Synthetic test item",
          quantity: 1,
          uom: "EA",
          unitPrice: 1000,
          gstPercent: 18,
          lineTotal: 1180,
        }],
      },
    },
  });

  const settingsPath = "/options/po-branding";
  const defaultSettings = await request(creator, settingsPath);
  assert.equal(defaultSettings.status, 200);
  assert.equal(defaultSettings.payload.data.allowAdminSelfApproval, false, "new organizations default to disabled");

  const attemptedCrossOrganizationChange = await request(foreignAdmin, settingsPath, "PATCH", {
    allowAdminSelfApproval: true,
    organizationId: organization.id,
  });
  assert.equal(attemptedCrossOrganizationChange.status, 200);
  assert.equal(attemptedCrossOrganizationChange.payload.data.allowAdminSelfApproval, true);
  assert.equal((await prisma.organization.findUnique({ where: { id: organization.id } }))?.allowAdminSelfApproval, false,
    "the target organization supplied in the body must not override the authenticated tenant scope");
  await request(foreignAdmin, settingsPath, "PATCH", { allowAdminSelfApproval: false });

  const malformedSetting = await request(creator, settingsPath, "PATCH", { allowAdminSelfApproval: "true" });
  assert.equal(malformedSetting.status, 400);

  const enable = await request(creator, settingsPath, "PATCH", { allowAdminSelfApproval: true });
  assert.equal(enable.status, 200, enable.payload.message);
  assert.equal(enable.payload.data.allowAdminSelfApproval, true);
  const enableAudit = await prisma.auditLog.findFirst({
    where: { organizationId: organization.id, action: "Organization.PoSelfApprovalPolicyChanged" },
    orderBy: { occurredAt: "desc" },
  });
  assert.equal(enableAudit?.performedByUserId, creator.id);
  assert.deepEqual(enableAudit?.changePayload, { allowAdminSelfApproval: { previousValue: false, newValue: true } });

  const unauthorizedSetting = await request(employee, settingsPath, "PATCH", { allowAdminSelfApproval: false });
  assert.equal(unauthorizedSetting.status, 403);
  const adminWithoutOrganizationSuperAdminClaim = await request(
    independentApprover,
    settingsPath,
    "PATCH",
    { allowAdminSelfApproval: true },
    { superAdminLevel: null },
  );
  assert.equal(adminWithoutOrganizationSuperAdminClaim.status, 403);
  const auditCountAfterUnauthorized = await prisma.auditLog.count({ where: { organizationId: organization.id, action: "Organization.PoSelfApprovalPolicyChanged" } });
  assert.equal(auditCountAfterUnauthorized, 1);

  const disabled = await request(creator, settingsPath, "PATCH", { allowAdminSelfApproval: false });
  assert.equal(disabled.status, 200);
  const selfBlockedPo = await createPo("PO-DISABLED", creator.id, "DRAFT");
  const submitted = await request(creator, `/purchase-orders/${selfBlockedPo.id}/submit-approval`, "POST", {});
  assert.equal(submitted.status, 200, submitted.payload.message);
  assert.equal(submitted.payload.data.status, "PENDING_APPROVAL", "the configured amount threshold still requires approval");
  const blockedResponse = await request(creator, `/purchase-orders/${selfBlockedPo.id}/approve`, "POST", {});
  assert.equal(blockedResponse.status, 403);
  assert.match(blockedResponse.payload.message ?? "", /independent authorized approver/i);
  const unchanged = await prisma.purchaseOrder.findUnique({ where: { id: selfBlockedPo.id } });
  assert.equal(unchanged?.status, "PENDING_APPROVAL");
  assert.equal(unchanged?.approvedAt, null);
  assert.equal(unchanged?.approvedByUserId, null);
  assert.equal(await prisma.auditLog.count({ where: { entityType: "PurchaseOrder", entityId: selfBlockedPo.id, action: "PurchaseOrder.Approved" } }), 0);

  const independentResponse = await request(independentApprover, `/purchase-orders/${selfBlockedPo.id}/approve`, "POST", {});
  assert.equal(independentResponse.status, 200, independentResponse.payload.message);
  const independentSaved = await prisma.purchaseOrder.findUnique({ where: { id: selfBlockedPo.id } });
  assert.equal(independentSaved?.status, "APPROVED");
  assert.equal(independentSaved?.approvedByUserId, independentApprover.id);

  await request(creator, settingsPath, "PATCH", { allowAdminSelfApproval: true });
  const enabledSelfPo = await createPo("PO-ENABLED", creator.id, "DRAFT");
  assert.equal((await prisma.purchaseOrder.findUnique({ where: { id: enabledSelfPo.id } }))?.status, "DRAFT",
    "enabling self-approval must not approve a PO on creation");
  const enabledSubmit = await request(creator, `/purchase-orders/${enabledSelfPo.id}/submit-approval`, "POST", {});
  assert.equal(enabledSubmit.status, 200);
  assert.equal(enabledSubmit.payload.data.status, "PENDING_APPROVAL");
  const enabledResponse = await request(creator, `/purchase-orders/${enabledSelfPo.id}/approve`, "POST", {});
  assert.equal(enabledResponse.status, 200, enabledResponse.payload.message);
  const enabledSaved = await prisma.purchaseOrder.findUnique({ where: { id: enabledSelfPo.id } });
  assert.equal(enabledSaved?.status, "APPROVED");
  assert.equal(enabledSaved?.approvedByUserId, creator.id);

  const employeeOwnPo = await createPo("PO-EMPLOYEE", employee.id, "PENDING_APPROVAL");
  const employeeApproval = await request(employee, `/purchase-orders/${employeeOwnPo.id}/approve`, "POST", {});
  assert.equal(employeeApproval.status, 403);
  assert.equal((await prisma.purchaseOrder.findUnique({ where: { id: employeeOwnPo.id } }))?.status, "PENDING_APPROVAL");

  const foreignApproval = await request(foreignAdmin, `/purchase-orders/${enabledSelfPo.id}/approve`, "POST", {});
  assert.equal(foreignApproval.status, 404);
  assert.equal((await prisma.purchaseOrder.findUnique({ where: { id: enabledSelfPo.id } }))?.approvedByUserId, creator.id);

  const disableAfterEnablePo = await createPo("PO-DISABLE-AGAIN", creator.id, "PENDING_APPROVAL");
  const disableAfterEnable = await request(creator, settingsPath, "PATCH", { allowAdminSelfApproval: false });
  assert.equal(disableAfterEnable.status, 200);
  assert.equal((await request(creator, `/purchase-orders/${disableAfterEnablePo.id}/approve`, "POST", {})).status, 403);

  await request(creator, settingsPath, "PATCH", { allowAdminSelfApproval: true });
  const concurrentPo = await createPo("PO-CONCURRENT", creator.id, "PENDING_APPROVAL");
  const concurrent = await Promise.all([
    request(creator, `/purchase-orders/${concurrentPo.id}/approve`, "POST", {}),
    request(creator, `/purchase-orders/${concurrentPo.id}/approve`, "POST", {}),
  ]);
  assert.equal(concurrent.filter((result) => result.status === 200).length, 1);
  const concurrentSaved = await prisma.purchaseOrder.findUnique({ where: { id: concurrentPo.id } });
  assert.equal(concurrentSaved?.status, "APPROVED");
  assert.equal(concurrentSaved?.approvedByUserId, creator.id);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (await prisma.auditLog.count({ where: { entityType: "PurchaseOrder", entityId: concurrentPo.id, action: "PurchaseOrder.Approved" } }) === 1) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(await prisma.auditLog.count({ where: { entityType: "PurchaseOrder", entityId: concurrentPo.id, action: "PurchaseOrder.Approved" } }), 1);

  const finalSetting = await request(creator, settingsPath);
  assert.equal(finalSetting.payload.data.allowAdminSelfApproval, true);
  const finalAuditCount = await prisma.auditLog.count({ where: { organizationId: organization.id, action: "Organization.PoSelfApprovalPolicyChanged" } });
  assert.equal(finalAuditCount, 5, "only persisted setting transitions are audited");

  const planSupport = [];
  for (const supportedPlan of plans) {
    const supportedOrganization = await prisma.organization.create({
      data: { name: supportedPlan.name, slug: `po-self-${supportedPlan.code.toLowerCase()}`, planId: supportedPlan.id },
    });
    const supportedAdmin = await createUser(`Admin ${supportedPlan.code}`, supportedOrganization.id, "PROCUREMENT_ADMIN");
    const before = await request(supportedAdmin, settingsPath);
    assert.equal(before.status, 200);
    assert.equal(before.payload.data.allowAdminSelfApproval, false);
    const enabled = await request(supportedAdmin, settingsPath, "PATCH", { allowAdminSelfApproval: true });
    assert.equal(enabled.status, 200, `${supportedPlan.code} must support this organization setting`);
    assert.equal(enabled.payload.data.allowAdminSelfApproval, true);
    planSupport.push({ plan: supportedPlan.code, persisted: (await prisma.organization.findUnique({ where: { id: supportedOrganization.id }, select: { allowAdminSelfApproval: true } }))?.allowAdminSelfApproval });
  }
  assert.ok(planSupport.every((entry) => entry.persisted === true));
  console.log(`PO_SELF_APPROVAL_EVIDENCE ${JSON.stringify({ default: defaultSettings.payload.data.allowAdminSelfApproval, disabledSelfApproval: blockedResponse.status, independentApproval: independentResponse.status, enabledSelfApproval: enabledResponse.status, employeeApproval: employeeApproval.status, crossTenantApproval: foreignApproval.status, thresholdSubmission: submitted.payload.data.status, auditTransitions: finalAuditCount, supportedPlans: planSupport })}`);
});
