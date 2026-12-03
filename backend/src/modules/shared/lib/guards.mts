import { AppError } from "@/middlewares/error.middleware.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";

export function assertBuyer(actor: JWTPayload): void {
  if (actor.actorType !== "BUYER") {
    throw new AppError("Forbidden: buyer access required", 403);
  }
}

/** Blocks VIEWER — use on any buyer write endpoint. */
export function assertBuyerCanWrite(actor: JWTPayload): void {
  assertBuyer(actor);
  if (actor.buyerPermission === "VIEWER") {
    throw new AppError("You have view-only access", 403);
  }
}

export function assertAdmin(actor: JWTPayload): void {
  if (
    actor.actorType !== "BUYER" ||
    actor.buyerPermission !== "PROCUREMENT_ADMIN"
  ) {
    throw new AppError("Forbidden: admin access required", 403);
  }
}

/** Tenant Super Admin is represented by the authenticated Procurement Admin claim. */
export function assertOrganizationSuperAdmin(actor: JWTPayload): void {
  if (
    actor.actorType !== "BUYER" ||
    actor.role !== "BUYER" ||
    !actor.organizationId ||
    actor.buyerPermission !== "PROCUREMENT_ADMIN" ||
    actor.superAdminLevel !== "PROCUREMENT_ADMIN"
  ) {
    throw new AppError("Forbidden: organization Super Admin access required", 403);
  }
}

export function assertBuyerCanAward(actor: JWTPayload): void {
  assertProcurementAdmin(actor);
}

export function assertVendor(actor: JWTPayload): void {
  if (actor.actorType !== "VENDOR" || !actor.vendorId) {
    throw new AppError("Forbidden: vendor access required", 403);
  }
}

export function assertProcurementAdmin(actor: JWTPayload): void {
  if (
    actor.actorType !== "BUYER" ||
    actor.buyerPermission !== "PROCUREMENT_ADMIN"
  ) {
    throw new AppError("Forbidden: procurement admin access required", 403);
  }
}
