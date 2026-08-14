import rateLimit from "express-rate-limit";
import {
  AUTH_RATE_LIMIT_WINDOW_MS,
  AUTH_RATE_LIMIT_MAX,
  FORGOT_PASSWORD_RATE_LIMIT_MAX,
} from "@constants/main.mts";

const isDevelopment = (process.env.NODE_ENV ?? "development") === "development";

const GLOBAL_WINDOW_MS = parseInt(
  process.env.RATE_LIMIT_WINDOW_MS ?? String(60 * 1000),
  10,
);
const GLOBAL_MAX = parseInt(process.env.RATE_LIMIT_MAX ?? "300", 10);

const rateLimitHandler = (_req: any, res: any) => {
  res.status(429).json({
    success: false,
    message: "Too many requests. Please try again later.",
  });
};

export const authRateLimit = rateLimit({
  windowMs: AUTH_RATE_LIMIT_WINDOW_MS,
  max: AUTH_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

export const forgotPasswordRateLimit = rateLimit({
  windowMs: AUTH_RATE_LIMIT_WINDOW_MS,
  max: FORGOT_PASSWORD_RATE_LIMIT_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

export const strictRateLimit = rateLimit({
  windowMs: AUTH_RATE_LIMIT_WINDOW_MS,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

export const globalRateLimiter = rateLimit({
  windowMs: GLOBAL_WINDOW_MS,
  max: GLOBAL_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) =>
    isDevelopment ||
    req.path.includes("/health") ||
    req.path.includes("/notifications/unread-count"),
  handler: rateLimitHandler,
});
