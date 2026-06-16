import jwt, { type SignOptions } from "jsonwebtoken";
import type {
  JWTPayload,
  RefreshTokenPayload,
  PasswordResetTokenPayload,
  MfaPendingTokenPayload,
} from "@/modules/auth/interface.mts";
import {
  ACCESS_TOKEN_EXPIRY_SECONDS,
  REFRESH_TOKEN_EXPIRY_SECONDS,
  PASSWORD_RESET_TOKEN_EXPIRY_SECONDS,
  MFA_PENDING_TOKEN_EXPIRY_SECONDS,
} from "@/constants/main.mts";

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

const ACCESS_EXPIRY = validateExpiry(
  env("JWT_EXPIRATION", "15m"),
  "JWT_EXPIRATION",
);
const REFRESH_EXPIRY = validateExpiry(
  env("JWT_REFRESH_EXPIRATION", "7d"),
  "JWT_REFRESH_EXPIRATION",
);
const RESET_EXPIRY = validateExpiry(
  env("PASSWORD_RESET_EXPIRATION", "5m"),
  "PASSWORD_RESET_EXPIRATION",
);
const MFA_PENDING_EXPIRY = validateExpiry(
  env("MFA_PENDING_EXPIRATION", "10m"),
  "MFA_PENDING_EXPIRATION",
);

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sign(payload: object, secret: string, options: SignOptions): string {
  return jwt.sign(payload, secret, options);
}

function verify<T>(token: string, secret: string): T {
  try {
    return jwt.verify(token, secret) as T;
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
  }): string {
    const body: PasswordResetTokenPayload = {
      sub: payload.userId,
      email: payload.email,
      type: "password_reset",
      actorType: payload.actorType,
    };
    return sign(body as object, RESET_SECRET, {
      expiresIn: RESET_EXPIRY as SignOptions["expiresIn"],
    });
  }

  static verifyPasswordResetToken(token: string): PasswordResetTokenPayload {
    const decoded = verify<PasswordResetTokenPayload>(token, RESET_SECRET);
    if (decoded.type !== "password_reset") {
      throw new TokenInvalidAuthError("Invalid token type");
    }
    return decoded;
  }

  static signMfaPendingToken(
    payload: Omit<MfaPendingTokenPayload, "type">,
  ): string {
    const body: MfaPendingTokenPayload = { ...payload, type: "mfa_pending" };
    return sign(body as object, RESET_SECRET, {
      expiresIn: MFA_PENDING_EXPIRY as SignOptions["expiresIn"],
    });
  }

  static verifyMfaPendingToken(token: string): MfaPendingTokenPayload {
    const decoded = verify<MfaPendingTokenPayload>(token, RESET_SECRET);
    if (decoded.type !== "mfa_pending") {
      throw new TokenInvalidAuthError("Invalid token type");
    }
    return decoded;
  }

  // ── Helpers ──────────────────────────────────────────────────────────────────

  static get accessTokenExpirySeconds(): number {
    return ACCESS_TOKEN_EXPIRY_SECONDS;
  }

  static get refreshTokenExpirySeconds(): number {
    return REFRESH_TOKEN_EXPIRY_SECONDS;
  }

  static get resetTokenExpirySeconds(): number {
    return PASSWORD_RESET_TOKEN_EXPIRY_SECONDS;
  }

  static get mfaPendingTokenExpirySeconds(): number {
    return MFA_PENDING_TOKEN_EXPIRY_SECONDS;
  }
}

export default JWTService;
