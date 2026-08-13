import JWTService, {
  TokenExpiredAuthError,
  TokenInvalidAuthError,
} from "@/lib/jwt.mts";
import { authRepository } from "@/modules/auth/repository.mts";
import type { JWTPayload } from "@/modules/auth/interface.mts";

export class AuthTokenError extends Error {
  constructor(
    message: string,
    readonly code: "MISSING" | "EXPIRED" | "INVALID" | "REVOKED" | "MALFORMED",
  ) {
    super(message);
    this.name = "AuthTokenError";
  }
}

/** Short-TTL cache: tokenVersion rarely changes; avoids DB on every request. */
const TOKEN_VERSION_TTL_MS = 5_000;
const tokenVersionCache = new Map<
  string,
  { version: number | null; expiresAt: number }
>();

async function getCachedTokenVersion(userId: string): Promise<number | null> {
  const now = Date.now();
  const hit = tokenVersionCache.get(userId);
  if (hit && hit.expiresAt > now) return hit.version;

  const version = await authRepository.getTokenVersion(userId);
  tokenVersionCache.set(userId, {
    version,
    expiresAt: now + TOKEN_VERSION_TTL_MS,
  });
  return version;
}

/** Call after logout / permission change so revocation is immediate. */
export function invalidateTokenVersionCache(userId?: string): void {
  if (userId) tokenVersionCache.delete(userId);
  else tokenVersionCache.clear();
}

export async function authenticateAccessToken(
  token: string | undefined | null,
): Promise<JWTPayload> {
  const normalized = token?.trim();
  if (!normalized) {
    throw new AuthTokenError("Unauthorized: No token provided", "MISSING");
  }

  let decoded: JWTPayload;
  try {
    decoded = JWTService.verifyAccessToken(normalized);
  } catch (err) {
    if (err instanceof TokenExpiredAuthError) {
      throw new AuthTokenError("Unauthorized: Token has expired", "EXPIRED");
    }
    if (err instanceof TokenInvalidAuthError) {
      throw new AuthTokenError("Unauthorized: Invalid token", "INVALID");
    }
    throw err;
  }

  if (
    !decoded.sub ||
    !decoded.actorType ||
    typeof decoded.tokenVersion !== "number"
  ) {
    throw new AuthTokenError(
      "Unauthorized: Malformed token payload",
      "MALFORMED",
    );
  }

  const dbTokenVersion = await getCachedTokenVersion(decoded.sub);
  if (dbTokenVersion === null || dbTokenVersion !== decoded.tokenVersion) {
    throw new AuthTokenError(
      "Unauthorized: Session expired or revoked",
      "REVOKED",
    );
  }

  return decoded;
}
