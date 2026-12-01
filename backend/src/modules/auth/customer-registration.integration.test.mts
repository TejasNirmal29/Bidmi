import assert from "node:assert/strict";
import test from "node:test";
import crypto from "node:crypto";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { CustomerRegistrationService } from "./customer-registration.mts";
import { processEmailOutboxBatch } from "@/modules/notification/email-outbox.mts";

test("verified registration persists one owner, a locked organization and billing setup on the disposable database", async () => {
  const previousEnabled = process.env.CUSTOMER_REGISTRATION_ENABLED;
  const previousOutboxEnabled = process.env.EMAIL_OUTBOX_ENABLED;
  process.env.CUSTOMER_REGISTRATION_ENABLED = "true";
  process.env.EMAIL_OUTBOX_ENABLED = "true";
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  const email = `phase28-${suffix}@example.invalid`;
  const slug = `phase28-${suffix}`;
  const service = new CustomerRegistrationService();

  try {
    await service.start({
      name: "Phase 28 Synthetic Owner",
      email,
      password: "StrongPhase28Pass1!",
      organizationName: "Phase 28 Synthetic Organization",
      organizationSlug: slug,
      companyType: "Private Limited",
    });
    const queued = await prisma.emailOutbox.findFirst({ where: { recipient: email, template: "REGISTRATION_VERIFICATION" }, orderBy: { createdAt: "desc" } });
    assert.ok(queued);
    let delivered: any;
    const batch = await processEmailOutboxBatch(async (message) => { delivered = message; }, 10, prisma, { idempotencyKeys: [queued.idempotencyKey] });
    assert.equal(batch.sent, 1);
    assert.equal((await prisma.emailOutbox.findUnique({ where: { id: queued.id } }))?.status, "SENT");
    const firstVerificationToken = new URL(String((delivered.payload as any).verificationUrl)).hash.slice("#token=".length);
    assert.match(firstVerificationToken, /^[a-f0-9]{64}$/);
    assert.equal(await prisma.organization.findUnique({ where: { slug } }), null);

    await service.resend(email);
    const resent = await prisma.emailOutbox.findFirst({
      where: { recipient: email, template: "REGISTRATION_VERIFICATION", idempotencyKey: { not: queued.idempotencyKey } },
      orderBy: { createdAt: "desc" },
    });
    assert.ok(resent);
    let redelivered: any;
    const resendBatch = await processEmailOutboxBatch(async (message) => { redelivered = message; }, 10, prisma, { idempotencyKeys: [resent.idempotencyKey] });
    assert.equal(resendBatch.sent, 1);
    assert.equal((await prisma.emailOutbox.findUnique({ where: { id: resent.id } }))?.status, "SENT");
    const verificationToken = new URL(String((redelivered.payload as any).verificationUrl)).hash.slice("#token=".length);
    assert.match(verificationToken, /^[a-f0-9]{64}$/);
    assert.notEqual(verificationToken, firstVerificationToken);
    const registration = await prisma.customerRegistration.findUnique({ where: { email } });
    assert.equal(registration?.tokenHash, crypto.createHash("sha256").update(verificationToken).digest("hex"));
    await assert.rejects(() => service.verify(firstVerificationToken));

    const result = await service.verify(verificationToken);
    assert.equal(result.completed, true);
    assert.equal(result.organizationSlug, slug);

    const organization = await prisma.organization.findUnique({
      where: { slug },
      include: { users: true, billingCustomer: true, plan: true },
    });
    assert.ok(organization);
    assert.equal(organization.billingEnforced, true);
    assert.equal(organization.plan.code, "ONBOARDING_PENDING");
    assert.equal(organization.companyType, "Private Limited");
    assert.equal(organization.billingCustomer?.contactEmail, email);
    assert.equal(organization.users.length, 1);
    assert.equal(organization.users[0]?.email, email);
    assert.equal(organization.users[0]?.role, "BUYER");
    assert.equal(organization.users[0]?.buyerPermission, "PROCUREMENT_ADMIN");
    assert.equal(organization.users[0]?.organizationId, organization.id);
    assert.equal(await prisma.notification.count({ where: { userId: organization.users[0]!.id, dedupeKey: `customer-onboarding:${organization.id}:welcome` } }), 1);

    const replay = await service.verify(verificationToken);
    assert.equal(replay.completed, true);
    assert.equal(await prisma.organization.count({ where: { slug } }), 1);
    assert.equal(await prisma.user.count({ where: { email } }), 1);
  } finally {
    if (previousEnabled === undefined) delete process.env.CUSTOMER_REGISTRATION_ENABLED;
    else process.env.CUSTOMER_REGISTRATION_ENABLED = previousEnabled;
    if (previousOutboxEnabled === undefined) delete process.env.EMAIL_OUTBOX_ENABLED;
    else process.env.EMAIL_OUTBOX_ENABLED = previousOutboxEnabled;
  }
});
