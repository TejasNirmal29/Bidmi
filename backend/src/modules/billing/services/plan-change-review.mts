import { randomUUID } from "node:crypto";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import { planChangePolicyBlockers, type CommercialPolicy } from "../domain/commercial-policy.mts";

export class PlanChangeReviewError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
    this.name = "PlanChangeReviewError";
  }
}

export class PlanChangeReviewService {
  async decide(input: {
    requestId: string;
    actorUserId: string;
    decision: "APPROVED" | "REJECTED";
    reason: string;
    policy: CommercialPolicy;
  }) {
    const reason = input.reason.trim();
    if (reason.length < 10 || reason.length > 500) throw new PlanChangeReviewError(400, "A review reason between 10 and 500 characters is required");

    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{
        id: string; organizationId: string; status: string; subscriptionId: string; currentPriceId: string;
        fromPlanPriceId: string; toPlanPriceId: string; toPlanCode: string; toInterval: "MONTH" | "YEAR";
        amountMinor: number; currency: string; razorpayPlanId: string | null; subscriptionStatus: string;
        cancelAtPeriodEnd: boolean; destinationActive: boolean; destinationApproved: boolean;
        destinationCurrent: boolean;
      }>>`
        SELECT request.id,request."organizationId",request.status,request."subscriptionId",
          subscription."planPriceId" AS "currentPriceId",request."fromPlanPriceId",request."toPlanPriceId",
          to_plan.code AS "toPlanCode",to_price.interval::text AS "toInterval",to_price."amountMinor",to_price.currency,
          to_price."razorpayPlanId",subscription.status::text AS "subscriptionStatus",subscription."cancelAtPeriodEnd",
          to_plan."isActive" AS "destinationActive",to_price."isApproved" AS "destinationApproved",
          (to_price."effectiveFrom" IS NOT NULL AND to_price."effectiveFrom"<=CURRENT_TIMESTAMP AND
            (to_price."effectiveUntil" IS NULL OR to_price."effectiveUntil">CURRENT_TIMESTAMP)) AS "destinationCurrent"
        FROM subscription_plan_change_requests request
        JOIN organization_subscriptions subscription ON subscription.id=request."subscriptionId" AND subscription."organizationId"=request."organizationId"
        JOIN plan_prices to_price ON to_price.id=request."toPlanPriceId"
        JOIN plans to_plan ON to_plan.id=to_price."planId"
        WHERE request.id=${input.requestId}
        FOR UPDATE OF request,subscription
      `;
      const row = rows[0];
      if (!row) throw new PlanChangeReviewError(404, "Plan change request was not found");
      if (row.status === input.decision) return { id: row.id, status: row.status, replayed: true };
      if (row.status !== "REQUESTED") throw new PlanChangeReviewError(409, "This plan change request is no longer awaiting review");

      if (input.decision === "APPROVED") {
        const policyBlockers = planChangePolicyBlockers(input.policy);
        if (policyBlockers.length) throw new PlanChangeReviewError(409, `Plan-change approval is blocked: ${policyBlockers.join("; ")}`);
        const approved = input.policy.prices.find((price) => price.approved && price.approvalRef &&
          price.planCode === row.toPlanCode && price.interval === row.toInterval && price.currency === row.currency &&
          price.amountMinor === row.amountMinor && price.razorpayPlanId === row.razorpayPlanId);
        if (!approved) throw new PlanChangeReviewError(409, "The destination price does not exactly match the approved commercial policy");
        const changedConditions = [
          !row.destinationCurrent && "destination price is outside its effective window",
          !row.destinationActive && "destination plan is inactive",
          !row.destinationApproved && "destination price is not approved in the billing catalog",
          !row.razorpayPlanId && "destination price has no provider plan mapping",
          row.subscriptionStatus !== "ACTIVE" && "subscription is not active",
          row.cancelAtPeriodEnd && "subscription cancellation is scheduled",
          row.currentPriceId !== row.fromPlanPriceId && "subscription price changed since request",
        ].filter(Boolean);
        if (changedConditions.length) throw new PlanChangeReviewError(409, `Plan-change review is blocked: ${changedConditions.join("; ")}`);
      }

      await tx.$executeRaw`
        UPDATE subscription_plan_change_requests SET status=${input.decision},"updatedAt"=CURRENT_TIMESTAMP
        WHERE id=${row.id} AND status='REQUESTED'
      `;
      await tx.$executeRaw`
        INSERT INTO billing_audit_logs (id,"organizationId","actorUserId",action,"entityType","entityId",details,"occurredAt")
        VALUES (${randomUUID()},${row.organizationId},${input.actorUserId},${input.decision === "APPROVED" ? "PlanChangeRequest.ApprovedForReview" : "PlanChangeRequest.Rejected"},
          'SubscriptionPlanChangeRequest',${row.id},${JSON.stringify({ reason, decision: input.decision })}::jsonb,CURRENT_TIMESTAMP)
      `;
      return { id: row.id, status: input.decision, replayed: false, providerUpdated: false, entitlementChanged: false };
    });
  }
}
