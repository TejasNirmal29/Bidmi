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
    throw new AppError("Forbidden: read-only access", 403);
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
