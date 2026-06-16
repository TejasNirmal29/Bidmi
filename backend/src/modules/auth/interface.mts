// ─── Actor Types ──────────────────────────────────────────────────────────────

export type ActorType = "BUYER" | "VENDOR";

// ─── JWT Payload ──────────────────────────────────────────────────────────────

export interface JWTPayload {
  sub: string;
  email: string;
  name: string;
  actorType: ActorType;
  vendorId?: string;
  tokenVersion: number;
  role: string;
  buyerPermission?: string | null;
  isSystemAdmin: boolean;
  superAdminLevel?: string | null;
  sessionId: string;
}

export interface RefreshTokenPayload {
  sub: string;
  sessionId: string;
  type: "refresh";
}

export interface PasswordResetTokenPayload {
  sub: string;
  email: string;
  type: "password_reset";
  actorType: ActorType;
}

export interface MfaPendingTokenPayload {
  sub: string;
  email: string;
  actorType: ActorType;
  type: "mfa_pending";
  purpose: "login" | "setup";
  tokenVersion: number;
  vendorId?: string;
}

// ─── Auth Response shapes ─────────────────────────────────────────────────────

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export interface BuyerMeResponse {
  id: string;
  email: string;
  name: string;
  role: string;
  buyerPermission: string;
  isSystemAdmin: boolean;
  superAdminLevel: string | null;
  jobTitle: string | null;
  phone: string | null;
  avatarUrl: string | null;
  lastLoginAt: Date | null;
}

export interface VendorMeResponse {
  id: string;
  email: string;
  name: string;
  role: string;
  actorType: "VENDOR";
  vendorId: string;
  avatarUrl: string | null;
  jobTitle: string | null;
  vendor: {
    id: string;
    vendorCode: string;
    tradingName: string;
    status: string;
    supplyCategory: string;
  } | null;
}