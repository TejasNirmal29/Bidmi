import type { ScheduledTask } from "node-cron";
import cron from "node-cron";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { runWithOrganization } from "@/lib/orgAls.mts";
import { mapPool } from "@/lib/mapPool.mts";
import { vendorBidUrl, vendorLoginUrl } from "@/lib/portalUrl.mts";
import { notifyFire } from "@/modules/shared/lib/side-effects.mts";
import { vendorMemberRepository } from "@/modules/shared/repositories/vendor-member.repository.mts";
import MailService from "@/utils/mailer.mts";
import { organizationCanReceiveClosingReminders } from "@/jobs/closingReminder.entitlement.mts";
import {
  CLAIM_STALE_MS,
  pendingReminderWhere,
} from "@/jobs/closingReminder.claim.mts";

const CRON_LOCK_ID = 3003;
const BATCH_SIZE = 50;
/** Over-fetch candidates so org-specific lead windows don't starve nearer RFQs. */
const CANDIDATE_FETCH = BATCH_SIZE * 4;
/** Cap look-ahead so we do not scan all future OPEN RFQs. */
const MAX_LEAD_HOURS = 168;
const DEFAULT_LEAD_HOURS = 24;
const REMINDER_EMAIL_CONCURRENCY = 5;
const CRON_SCHEDULE = process.env.CLOSING_REMINDER_CRON ?? "*/15 * * * *";

export { CLAIM_STALE_MS, pendingReminderWhere };

let _isRunning = false;
let _task: ScheduledTask | null = null;

type VendorMailTarget = {
  vendorId: string;
  tradingName: string;
  primaryEmail: string | null;
  secondaryEmail: string | null;
  memberEmails: Array<string | null | undefined>;
  memberName: string | null;
};

type ReminderBatch = {
  organizationId: string;
  rfqId: string;
  rfqCode: string;
  rfqTitle: string;
  organizationName: string;
  organizationSlug: string;
  submissionDeadline: Date;
  vendors: VendorMailTarget[];
};

function uniqueEmails(
  ...candidates: Array<string | null | undefined>
): string[] {
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const raw of candidates) {
    const email = raw?.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    emails.push(email);
  }
  return emails;
}

function formatDeadlineLabel(value: Date): string {
  return value.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
}

function hoursRemainingLabel(deadline: Date, now: Date): string {
  const ms = Math.max(0, deadline.getTime() - now.getTime());
  const hours = Math.max(1, Math.ceil(ms / 3_600_000));
  if (hours < 48) return `about ${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.ceil(hours / 24);
  return `about ${days} day${days === 1 ? "" : "s"}`;
}

function resolveLeadHours(raw: number): number {
  if (raw > 0) return Math.min(raw, MAX_LEAD_HOURS);
  return DEFAULT_LEAD_HOURS;
}

async function clearClosingReminderClaim(
  rfqId: string,
  vendorIds: string[],
): Promise<void> {
  if (!vendorIds.length) return;
  await prisma.rfqVendor.updateMany({
    where: {
      rfqId,
      vendorId: { in: vendorIds },
      closingReminderSentAt: null,
    },
    data: { closingReminderClaimedAt: null },
  });
}

async function markClosingReminderSent(
  rfqId: string,
  vendorIds: string[],
): Promise<void> {
  if (!vendorIds.length) return;
  await prisma.rfqVendor.updateMany({
    where: { rfqId, vendorId: { in: vendorIds } },
    data: {
      closingReminderSentAt: new Date(),
      closingReminderClaimedAt: null,
    },
  });
}

/**
 * Emails invited vendors (without a submitted/revised quote) when an OPEN RFQ
 * is within the org's submissionReminderLeadHours window. Soft-claims under an
 * advisory lock (separate from permanent sentAt) so a crash mid-SMTP can reclaim
 * after CLAIM_STALE_MS. Permanent sentAt is written only after successful send
 * or a permanent skip (no address). Failed SMTP clears the claim for retry.
 * Skips soft-deleted orgs and organizations whose effective subscription/trial
 * does not include reminders. The assigned base plan can differ after billing
 * enforcement or an upgrade, so it is not an entitlement source here.
 */
export async function processClosingReminders(): Promise<number> {
  if (_isRunning) {
    console.warn("[cron] Closing reminder job already running — skipping");
    return 0;
  }

  _isRunning = true;
  try {
    const now = new Date();
    const windowEnd = new Date(now.getTime() + MAX_LEAD_HOURS * 3_600_000);
    const pendingWhere = pendingReminderWhere(now);
    const batches: ReminderBatch[] = [];

    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${CRON_LOCK_ID})`;

      const fetchCandidatePage = (skip: number) => tx.rfq.findMany({
        where: {
          status: "OPEN",
          submissionDeadline: { gt: now, lte: windowEnd },
          organization: { deletedAt: null },
          invitedVendors: { some: pendingWhere },
        },
        select: {
          id: true,
          rfqCode: true,
          title: true,
          organizationId: true,
          submissionDeadline: true,
          organization: { select: { name: true, slug: true, submissionReminderLeadHours: true } },
          invitedVendors: {
            where: pendingWhere,
            select: {
              vendorId: true,
              vendor: { select: { id: true, tradingName: true, primaryEmail: true, secondaryEmail: true, status: true, members: { select: { user: { select: { email: true, name: true } } } } } },
            },
          },
          quotations: { where: { status: { in: ["SUBMITTED", "REVISED"] } }, select: { vendorId: true } },
        },
        take: CANDIDATE_FETCH,
        skip,
        orderBy: [{ submissionDeadline: "asc" }, { id: "asc" }],
      });
      let offset = 0;
      let page = await fetchCandidatePage(offset);
      const reminderEntitlement = new Map<string, boolean>();
      while (page.length) {
        const organizationIds = [...new Set(page.map((rfq) => rfq.organizationId))];
        await Promise.all(organizationIds.map(async (organizationId) => {
          if (!reminderEntitlement.has(organizationId)) {
            reminderEntitlement.set(organizationId, await organizationCanReceiveClosingReminders(organizationId));
          }
        }));

        for (const rfq of page) {
          if (batches.length >= BATCH_SIZE) break;
          if (!reminderEntitlement.get(rfq.organizationId)) continue;
          if (!rfq.submissionDeadline) continue;

          const leadHours = resolveLeadHours(
            rfq.organization.submissionReminderLeadHours,
          );
          const remindAfter = new Date(
            rfq.submissionDeadline.getTime() - leadHours * 3_600_000,
          );
          if (now < remindAfter) continue;

          const alreadyQuoted = new Set(
            rfq.quotations.map((q) => q.vendorId).filter(Boolean) as string[],
          );

          const pendingRows = rfq.invitedVendors.filter(
            (row) =>
              row.vendor &&
              (row.vendor.status === "ACTIVE" ||
                row.vendor.status === "PENDING") &&
              !alreadyQuoted.has(row.vendorId),
          );

        // Everyone already quoted (or no eligible vendors): mark permanently
        // sent so this RFQ is not scanned again.
          if (!pendingRows.length) {
            await tx.rfqVendor.updateMany({
              where: {
                rfqId: rfq.id,
                closingReminderSentAt: null,
              },
              data: {
                closingReminderSentAt: now,
                closingReminderClaimedAt: null,
              },
            });
            continue;
          }

          const vendorIds = pendingRows.map((p) => p.vendorId);
        // Soft-claim under the lock so concurrent workers do not double-send.
        // Cleared on SMTP failure; reclaimed after CLAIM_STALE_MS on crash.
          await tx.rfqVendor.updateMany({
            where: {
              rfqId: rfq.id,
              vendorId: { in: vendorIds },
              ...pendingWhere,
            },
            data: { closingReminderClaimedAt: now },
          });

          batches.push({
            organizationId: rfq.organizationId,
            rfqId: rfq.id,
            rfqCode: rfq.rfqCode,
            rfqTitle: rfq.title,
            organizationName: rfq.organization.name,
            organizationSlug: rfq.organization.slug,
            submissionDeadline: rfq.submissionDeadline,
            vendors: pendingRows.map((row) => ({
              vendorId: row.vendorId,
              tradingName: row.vendor!.tradingName,
              primaryEmail: row.vendor!.primaryEmail,
              secondaryEmail: row.vendor!.secondaryEmail,
              memberEmails: row.vendor!.members.map((m) => m.user?.email),
              memberName: row.vendor!.members[0]?.user?.name ?? null,
            })),
          });
        }
        if (batches.length >= BATCH_SIZE || page.length < CANDIDATE_FETCH) break;
        offset += page.length;
        page = await fetchCandidatePage(offset);
      }
    });

    let emailed = 0;

    for (const batch of batches) {
      const allVendorIds = batch.vendors.map((v) => v.vendorId);
      try {
        await runWithOrganization(batch.organizationId, async () => {
          const loginUrl = vendorLoginUrl(batch.organizationSlug);
          const deadlineLabel = formatDeadlineLabel(batch.submissionDeadline);
          const remaining = hoursRemainingLabel(batch.submissionDeadline, now);
          const portalUrl = vendorBidUrl(batch.rfqId);
          const failedVendorIds: string[] = [];
          const sentVendorIds: string[] = [];

          const settled = await mapPool(
            batch.vendors,
            REMINDER_EMAIL_CONCURRENCY,
            async (vendor) => {
              const emails = uniqueEmails(
                ...vendor.memberEmails,
                vendor.primaryEmail,
                vendor.secondaryEmail,
              );
              if (!emails.length) {
                console.warn(
                  `[closing-reminder] no email for vendor ${vendor.vendorId} on ${batch.rfqCode}`,
                );
                // Permanent skip — mark sent immediately so crash cannot reclaim.
                await markClosingReminderSent(batch.rfqId, [vendor.vendorId]);
                return "skipped" as const;
              }
              const [to, ...cc] = emails;
              await MailService.sendRfqClosingSoonEmail({
                to,
                cc: cc.length ? cc : undefined,
                vendorName: vendor.memberName ?? vendor.tradingName,
                organizationName: batch.organizationName,
                rfqCode: batch.rfqCode,
                rfqTitle: batch.rfqTitle,
                portalUrl,
                loginUrl,
                submissionDeadlineLabel: deadlineLabel,
                hoursRemainingLabel: remaining,
              });
              // Persist before returning so a crash after SMTP cannot double-send.
              await markClosingReminderSent(batch.rfqId, [vendor.vendorId]);
              return "sent" as const;
            },
          );

          for (let i = 0; i < settled.length; i += 1) {
            const result = settled[i]!;
            const vendor = batch.vendors[i]!;
            if (result.status === "fulfilled") {
              if (result.value === "sent") {
                sentVendorIds.push(vendor.vendorId);
                emailed += 1;
              }
              continue;
            }
            failedVendorIds.push(vendor.vendorId);
            console.error(
              `[closing-reminder] mail failed rfq=${batch.rfqCode} vendor=${vendor.vendorId}:`,
              result.reason,
            );
          }

          if (failedVendorIds.length) {
            await clearClosingReminderClaim(batch.rfqId, failedVendorIds);
          }

          if (sentVendorIds.length) {
            const vendorUserIds =
              await vendorMemberRepository.findUserIdsByVendorIds(
                sentVendorIds,
              );
            notifyFire(vendorUserIds, {
              title: "Bidding closes soon",
              bodyText: `${batch.rfqCode} closes ${remaining}. Submit your quotation before the deadline.`,
              actionUrl: `/vendor/bids/${batch.rfqId}`,
            });
          }
        });
      } catch (err) {
        // Unexpected failure after soft-claim — release so the next tick retries.
        await clearClosingReminderClaim(batch.rfqId, allVendorIds);
        console.error(
          `[closing-reminder] batch failed rfq=${batch.rfqCode}:`,
          err,
        );
      }
    }

    if (emailed || batches.length) {
      console.log(
        `[cron] Closing reminders: ${batches.length} RFQ(s), ${emailed} email(s)`,
      );
    }
    return emailed;
  } finally {
    _isRunning = false;
  }
}

export function startClosingReminderJob(): void {
  if (process.env.DISABLE_CLOSING_REMINDER_CRON === "true") {
    console.log(
      "[cron] Closing reminder job disabled via DISABLE_CLOSING_REMINDER_CRON",
    );
    return;
  }

  if (_task) return;

  _task = cron.schedule(CRON_SCHEDULE, () => {
    processClosingReminders().catch((err) => {
      console.error("[cron] Closing reminder job failed:", err);
    });
  });

  console.log(`[cron] Closing reminder job scheduled (${CRON_SCHEDULE})`);
}

export function stopClosingReminderJob(): void {
  if (!_task) return;
  _task.stop();
  _task = null;
  console.log("[cron] Closing reminder job stopped.");
}

export async function waitForClosingReminderJobIdle(
  timeoutMs = 3_000,
): Promise<void> {
  const start = Date.now();
  while (_isRunning) {
    if (Date.now() - start >= timeoutMs) {
      console.warn(
        `[cron] Closing reminder still running after ${timeoutMs}ms — continuing shutdown`,
      );
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}
