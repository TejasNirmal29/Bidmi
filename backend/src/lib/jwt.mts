import crypto from "crypto";
import jwt, { type SignOptions } from "jsonwebtoken";
import type {
  JWTPayload,
  RefreshTokenPayload,
  PasswordResetTokenPayload,
  MfaPendingTokenPayload,
} from "@/modules/auth/interface.mts";

// ─── Typed error classes ──────────────────────────────────────────────────────

export class TokenExpiredAuthError extends Error {
  constructor() {
    super("Token has expired");
    this.name = "TokenExpiredAuthError";
  }
}

export class TokenInvalidAuthError extends Error {
  constructor(reason?: string) {
    super(reason ?? "Token is invalid");
    this.name = "TokenInvalidAuthError";
  }
}

// ─── Config resolution (once at module load) ──────────────────────────────────

function env(key: string, fallback?: string): string {
  const val = (process.env[key] ?? fallback)?.trim();
  if (!val) throw new Error(`Environment variable ${key} is not defined.`);
  return val;
}

function validateExpiry(value: string, key: string): string {
  const normalized = value.trim();
  if (!/^\d+$/.test(normalized) && !/^\d+\s*(s|m|h|d|w|y)$/.test(normalized)) {
    throw new Error(`${key} value "${normalized}" is not a valid JWT duration.`);
  }
  return normalized;
}

const isSecureRuntime =
  (process.env.NODE_ENV ?? "development") === "production" ||
  process.env.NODE_ENV === "staging";

const ACCESS_SECRET = env("JWT_SECRET");
const REFRESH_SECRET = isSecureRuntime
  ? env("JWT_REFRESH_SECRET")
  : env("JWT_REFRESH_SECRET", env("JWT_SECRET"));
const RESET_SECRET = isSecureRuntime
  ? env("JWT_RESET_SECRET")
  : env("JWT_RESET_SECRET", env("JWT_SECRET"));
const MFA_PENDING_SECRET = isSecureRuntime
  ? env("JWT_MFA_PENDING_SECRET")
  : env("JWT_MFA_PENDING_SECRET", RESET_SECRET);

const ACCESS_EXPIRY = validateExpiry(
  env("JWT_EXPIRATION", "15m"),
  "JWT_EXPIRATION",
);
const REFRESH_EXPIRY = validateExpiry(
  env("JWT_REFRESH_EXPIRATION", "7d"),
  "JWT_REFRESH_EXPIRATION",
);
const RESET_EXPIRY = validateExpiry(
  env("PASSWORD_RESET_EXPIRATION", "30m"),
  "PASSWORD_RESET_EXPIRATION",
);
const MFA_PENDING_EXPIRY = validateExpiry(
  env("MFA_PENDING_EXPIRATION", "10m"),
  "MFA_PENDING_EXPIRATION",
);

// ─── Helpers ──────────────────────────────────────────────────────────────────

function durationToSeconds(value: string): number {
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const match = trimmed.match(/^(\d+)\s*(s|m|h|d|w|y)$/i);
  if (!match) {
    throw new Error(`Cannot parse JWT duration "${value}"`);
  }
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1,
    m: 60,
    h: 3600,
    d: 86400,
    w: 604800,
    y: 31536000,
  };
  return amount * (multipliers[unit] ?? 1);
}

function sign(payload: object, secret: string, options: SignOptions): string {
  return jwt.sign(payload, secret, { ...options, algorithm: "HS256" });
}

function verify<T>(token: string, secret: string): T {
  try {
    return jwt.verify(token, secret, { algorithms: ["HS256"] }) as T;
  } catch (err) {
    if (err instanceof jwt.TokenExpiredError) throw new TokenExpiredAuthError();
    if (err instanceof jwt.NotBeforeError)
      throw new TokenInvalidAuthError("Token not yet valid");
    if (err instanceof jwt.JsonWebTokenError)
      throw new TokenInvalidAuthError(err.message);
    throw err;
  }
}

// ─── Service ──────────────────────────────────────────────────────────────────

class JWTService {
  // ── Access token ────────────────────────────────────────────────────────────

  static signAccessToken(payload: JWTPayload): string {
    return sign(payload as object, ACCESS_SECRET, {
      expiresIn: ACCESS_EXPIRY as SignOptions["expiresIn"],
    });
  }

  static verifyAccessToken(token: string): JWTPayload {
    return verify<JWTPayload>(token, ACCESS_SECRET);
  }

  // ── Refresh token ────────────────────────────────────────────────────────────

  static signRefreshToken(payload: RefreshTokenPayload): string {
    return sign(payload as object, REFRESH_SECRET, {
      expiresIn: REFRESH_EXPIRY as SignOptions["expiresIn"],
    });
  }

  static verifyRefreshToken(token: string): RefreshTokenPayload {
    const decoded = verify<RefreshTokenPayload>(token, REFRESH_SECRET);
    if (decoded.type !== "refresh") {
      throw new TokenInvalidAuthError("Invalid token type");
    }
    return decoded;
  }

  // ── Password reset token ─────────────────────────────────────────────────────

  static signPasswordResetToken(payload: {
    userId: string;
    email: string;
    actorType: "BUYER" | "VENDOR";
    tokenVersion: number;
  }): { token: string; jti: string } {
    const jti = crypto.randomUUID();
    const body: PasswordResetTokenPayload = {
      sub: payload.userId,
      email: payload.email,
      type: "password_reset",
      actorType: payload.actorType,
      tokenVersion: payload.tokenVersion,
    };
    const token = sign(body as object, RESET_SECRET, {
      expiresIn: RESET_EXPIRY as SignOptions["expiresIn"],
      jwtid: jti,
    });
    return { token, jti };
  }

  static verifyPasswordResetToken(token: string): PasswordResetTokenPayload {
    const decoded = verify<PasswordResetTokenPayload & { jti?: string }>(
      token,
      RESET_SECRET,
    );
    if (decoded.type !== "password_reset") {
      throw new TokenInvalidAuthError("Invalid token type");
    }
    return decoded;
  }

  static signMfaPendingToken(
    payload: Omit<MfaPendingTokenPayload, "type">,
  ): string {
    const body: MfaPendingTokenPayload = { ...payload, type: "mfa_pending" };
    return sign(body as object, MFA_PENDING_SECRET, {
      expiresIn: MFA_PENDING_EXPIRY as SignOptions["expiresIn"],
    });
  }

  static verifyMfaPendingToken(token: string): MfaPendingTokenPayload {
    const decoded = verify<MfaPendingTokenPayload>(token, MFA_PENDING_SECRET);
    if (decoded.type !== "mfa_pending") {
      throw new TokenInvalidAuthError("Invalid token type");
    }
    return decoded;
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  static get accessTokenExpirySeconds(): number {
    return durationToSeconds(ACCESS_EXPIRY);
  }

  static get refreshTokenExpirySeconds(): number {
    return durationToSeconds(REFRESH_EXPIRY);
  }

  static get resetTokenExpirySeconds(): number {
    return durationToSeconds(RESET_EXPIRY);
  }

  static get mfaPendingTokenExpirySeconds(): number {
    return durationToSeconds(MFA_PENDING_EXPIRY);
  }
}

export default JWTService;
