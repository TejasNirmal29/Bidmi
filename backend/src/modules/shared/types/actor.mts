import type { JWTPayload } from "@/modules/auth/interface.mts";

export type { JWTPayload };

export function getActor(req: { user?: JWTPayload }): JWTPayload {
  if (!req.user) {
    throw new Error("Unauthorized");
  }
  return req.user;
}
