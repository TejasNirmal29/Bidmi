import { randomUUID } from "node:crypto";
import { prismaUnscoped as prisma } from "@/lib/prisma.mts";
import type { CommercialPolicy } from "../domain/commercial-policy.mts";
import { classifyCustomerPlanChange, customerPlanChangeBlocker } from "../domain/customer-plan-change-policy.mts";
import {
  PlanChangeExecutionError,
  PlanChangeExecutionService,
} from "./plan-change-execution.service.mts";

export class PlanChangeRequestError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
    this.name = "PlanChangeRequestError";
  }
}

type RequestInput = {
  organizationId: string;
  actorUserId: string;
  planCode: string;
  interval: "MONTH" | "YEAR";
  idempotencyKey: string;
  policy: CommercialPolicy;
};

/** Records an authorized, non-chargeable customer request. It never edits provider or entitlement state. */
export class PlanChangeRequestService {
  async request(input: RequestInput) {
    if (!input.idempotencyKey.trim() || input.idempotencyKey.length > 200) {
      throw new PlanChangeRequestError(400, "A valid Idempotency-Key header is required");
    }
    try {
      return await prisma.$transaction(async (tx) => {
        const organization = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM organizations WHERE id=${input.organizationId} AND status='ACTIVE' AND "deletedAt" IS NULL FOR UPDATE
        `;
        if (!organization.length) throw new PlanChangeRequestError(404, "Active organization was not found");
        const prior = await tx.$queryRaw<Array<{ id: string; status: string; planCode: string; interval: "MONTH" | "YEAR"; createdAt: Date }>>`
          SELECT request.id,request.status,plan.code AS "planCode",price.interval::text AS interval,request."createdAt"
          FROM subscription_plan_change_requests request
          JOIN plan_prices price ON price.id=request."toPlanPriceId"
          JOIN plans plan ON plan.id=price."planId"
          WHERE request."organizationId"=${input.organizationId} AND request."idempotencyKey"=${input.idempotencyKey}
          LIMIT 1
        `;
        if (prior.length) {
          const request = prior[0]!;
          if (request.planCode !== input.planCode || request.interval !== input.interval) {
            throw new PlanChangeRequestError(409, "Idempotency key was already used for a different plan change");
          }
          return { ...request, replayed: true };
        }

        const current = await tx.$queryRaw<Array<{ subscriptionId: string; status: string; cancelAtPeriodEnd: boolean; currentPeriodEnd: Date; fromPriceId: string; currentPlanCode: string; currentInterval: "MONTH" | "YEAR"; currentAmountMinor: number | null }>>`
          SELECT subscription.id AS "subscriptionId",subscription.status::text AS status,subscription."cancelAtPeriodEnd",
            subscription."currentPeriodEnd",
            current_price.id AS "fromPriceId",current_plan.code AS "currentPlanCode",current_price.interval::text AS "currentInterval",
            current_price."amountMinor" AS "currentAmountMinor"
          FROM organization_subscriptions subscription
          JOIN plan_prices current_price ON current_price.id=subscription."planPriceId"
          JOIN plans current_plan ON current_plan.id=current_price."planId"
          WHERE subscription."organizationId"=${input.organizationId} AND subscription.status='ACTIVE'
            AND subscription."currentPeriodEnd" IS NOT NULL AND subscription."currentPeriodEnd">CURRENT_TIMESTAMP
          ORDER BY subscription."createdAt" DESC LIMIT 1 FOR UPDATE OF subscription
        `;
        if (!current.length) throw new PlanChangeRequestError(409, "A current paid subscription is required for a plan change. If your plan has ended, choose a plan from Billing to start a new subscription.");
        const subscription = current[0]!;
        if (subscription.cancelAtPeriodEnd) throw new PlanChangeRequestError(409, "A plan change cannot be requested while cancellation is scheduled");
        if (subscription.currentPlanCode === input.planCode && subscription.currentInterval === input.interval) {
          throw new PlanChangeRequestError(409, "The organization already has this plan and billing interval");
        }

        const destination = await tx.$queryRaw<Array<{ id: string; currency: string; amountMinor: number; razorpayPlanId: string | null }>>`
          SELECT price.id,price.currency,price."amountMinor",price."razorpayPlanId"
          FROM plan_prices price JOIN plans plan ON plan.id=price."planId"
          WHERE plan.code=${input.planCode} AND plan."isActive"=true AND plan."isInternal"=false
            AND price.interval=${input.interval}::"BillingInterval" AND price."isApproved"=true
            AND price."amountMinor" IS NOT NULL AND price."razorpayPlanId" IS NOT NULL
            AND price."effectiveFrom" IS NOT NULL AND price."effectiveFrom"<=CURRENT_TIMESTAMP
            AND (price."effectiveUntil" IS NULL OR price."effectiveUntil">CURRENT_TIMESTAMP)
          ORDER BY price.version DESC,price."effectiveFrom" DESC LIMIT 1
        `;
        const price = destination[0];
        if (!price) {
          throw new PlanChangeRequestError(409, "The requested plan and interval do not have a current Razorpay-connected price");
        }
        const changeDirection = classifyCustomerPlanChange({
          currentPlanCode: subscription.currentPlanCode,
          targetPlanCode: input.planCode,
          currentInterval: subscription.currentInterval,
          targetInterval: input.interval,
          currentAmountMinor: subscription.currentAmountMinor,
          targetAmountMinor: price.amountMinor,
        });
        const changeBlocker = customerPlanChangeBlocker(changeDirection);
        if (changeBlocker) throw new PlanChangeRequestError(409, changeBlocker);

        const pending = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM subscription_plan_change_requests
          WHERE "organizationId"=${input.organizationId} AND status IN ('REQUESTED','APPROVED','PROCESSING') LIMIT 1
        `;
        if (pending.length) throw new PlanChangeRequestError(409, "A plan change request is already awaiting review");

        const id = randomUUID();
        const inserted = await tx.$queryRaw<Array<{ id: string; status: string; createdAt: Date }>>`
          INSERT INTO subscription_plan_change_requests
            (id,"organizationId","subscriptionId","fromPlanPriceId","toPlanPriceId","requestedByUserId","idempotencyKey",status,"createdAt","updatedAt")
          VALUES (${id},${input.organizationId},${subscription.subscriptionId},${subscription.fromPriceId},${price.id},${input.actorUserId},${input.idempotencyKey},'REQUESTED',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
          RETURNING id,status,"createdAt"
        `;
        return {
          ...inserted[0]!, replayed: false,
          current: { planCode: subscription.currentPlanCode, interval: subscription.currentInterval },
          target: { planCode: input.planCode, interval: input.interval, currency: price.currency, amountMinor: price.amountMinor },
        };
      });
    } catch (error) {
      if (error instanceof PlanChangeRequestError) throw error;
      const code = (error as { code?: string }).code;
      if (code === "P2002" || code === "23505" || code === "P2034") {
        throw new PlanChangeRequestError(409, "A conflicting plan change request exists; refresh billing status and retry");
      }
      throw error;
    }
  }

  async getPending(organizationId: string) {
    const rows = await prisma.$queryRaw<Array<{
      id: string; status: string; currentPlanCode: string; currentInterval: string; targetPlanCode: string;
      targetInterval: string; amountMinor: number; currency: string; createdAt: Date;
      operationStatus: string | null; operationAuthorizationAvailable: boolean;
    }>>`
      SELECT request.id,request.status,current_plan.code AS "currentPlanCode",current_price.interval::text AS "currentInterval",
        target_plan.code AS "targetPlanCode",target_price.interval::text AS "targetInterval",
        target_price."amountMinor",target_price.currency,request."createdAt",
        operation.status AS "operationStatus",
        COALESCE(operation.status='AUTHORIZATION_PENDING' AND operation."expiresAt">CURRENT_TIMESTAMP,FALSE) AS "operationAuthorizationAvailable"
      FROM subscription_plan_change_requests request
      JOIN plan_prices current_price ON current_price.id=request."fromPlanPriceId"
      JOIN plans current_plan ON current_plan.id=current_price."planId"
      JOIN plan_prices target_price ON target_price.id=request."toPlanPriceId"
      JOIN plans target_plan ON target_plan.id=target_price."planId"
      LEFT JOIN LATERAL (
        SELECT op.status,op."expiresAt"
        FROM plan_change_payment_operations op
        WHERE op."organizationId"=request."organizationId" AND op."planChangeRequestId"=request.id
        ORDER BY op."createdAt" DESC,op.id DESC LIMIT 1
      ) operation ON TRUE
      WHERE request."organizationId"=${organizationId} AND request.status IN ('REQUESTED','APPROVED','PROCESSING')
      ORDER BY request."createdAt" DESC LIMIT 1
    `;
    return rows[0] ? withBuyerOperationStatus(rows[0]) : null;
  }

  async getLatest(organizationId: string) {
    const rows = await prisma.$queryRaw<Array<{
      id: string; status: string; currentPlanCode: string; currentInterval: string; targetPlanCode: string;
      targetInterval: string; amountMinor: number; currency: string; createdAt: Date;
      operationStatus: string | null; operationAuthorizationAvailable: boolean;
    }>>`
      SELECT request.id,request.status,current_plan.code AS "currentPlanCode",current_price.interval::text AS "currentInterval",
        target_plan.code AS "targetPlanCode",target_price.interval::text AS "targetInterval",
        target_price."amountMinor",target_price.currency,request."createdAt",
        operation.status AS "operationStatus",
        COALESCE(operation.status='AUTHORIZATION_PENDING' AND operation."expiresAt">CURRENT_TIMESTAMP,FALSE) AS "operationAuthorizationAvailable"
      FROM subscription_plan_change_requests request
      JOIN plan_prices current_price ON current_price.id=request."fromPlanPriceId"
      JOIN plans current_plan ON current_plan.id=current_price."planId"
      JOIN plan_prices target_price ON target_price.id=request."toPlanPriceId"
      JOIN plans target_plan ON target_plan.id=target_price."planId"
      LEFT JOIN LATERAL (
        SELECT op.status,op."expiresAt"
        FROM plan_change_payment_operations op
        WHERE op."organizationId"=request."organizationId" AND op."planChangeRequestId"=request.id
        ORDER BY op."createdAt" DESC,op.id DESC LIMIT 1
      ) operation ON TRUE
      WHERE request."organizationId"=${organizationId}
      ORDER BY request."createdAt" DESC,request.id DESC LIMIT 1
    `;
    return rows[0] ? withBuyerOperationStatus(rows[0]) : null;
  }

  async withdraw(organizationId: string, requestId: string, actorUserId = "system") {
    try {
      const res = await new PlanChangeExecutionService().cancel({
        organizationId,
        requestId,
        actorUserId,
        reason: "Buyer withdrawal",
      });
      return { id: requestId, withdrawn: true, replayed: (res as any).replayed ?? false };
    } catch (err) {
      if (err instanceof PlanChangeExecutionError) {
        throw new PlanChangeRequestError(err.statusCode, err.message);
      }
      throw err;
    }
  }
}

function withBuyerOperationStatus<T extends {
  operationStatus: string | null;
  operationAuthorizationAvailable: boolean;
}>(row: T) {
  const { operationStatus, operationAuthorizationAvailable, ...change } = row;
  return {
    ...change,
    paymentOperation: operationStatus === null ? null : {
      status: operationStatus,
      authorizationAvailable: operationAuthorizationAvailable,
    },
  };
}
