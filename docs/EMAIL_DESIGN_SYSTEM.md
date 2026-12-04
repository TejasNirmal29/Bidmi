# BID MI Email Design System

## Shared renderer

`backend/src/modules/notification/email-template-system.mts` is the typed registry and shared layout module. It validates each template's input with a strict Zod schema, escapes text values, rejects unsafe subject headers, and validates actionable URLs. The renderer outputs a responsive, table-based HTML message and a plain-text alternative. All templates share the BID MI maroon header (`#5C1333`), soft surface (`#FAF6F8`), existing `/logo.png` brand asset when `FRONTEND_URL` is configured, the “Powered by Iravya” label, and the Racca Infotech Pvt. Ltd. footer.

The content width is capped at 600px. HTML uses inline styles, readable system font fallbacks, accessible image alt text, and table-based buttons. Text-only fallback keeps the message title, greeting, details, action URL, security copy, and company brand.

## Safety rules

- Dynamic text is escaped before being inserted into template HTML. Values used as links pass `assertTrustedEmailUrl`.
- External links require HTTPS and must match `FRONTEND_URL` or `VENDOR_PORTAL_URL`; development HTTP is limited to loopback.
- Email subjects reject line breaks, control characters, blank values, and values over 255 characters.
- Authentication actions remain application-authenticated or token-bound; email does not approve business actions.
- Trial welcome is queued in the same transaction as the persisted trial and uses that subscription's dates and plan limits. It is idempotent by subscription.
- No email template adds tracking pixels, external analytics, or SMTP configuration.

## Delivery

Transactional registration, trial, billing lifecycle, enterprise inquiry, and purchase-order-issued events use the existing durable email outbox and its retry/idempotency worker. Password reset, vendor invitation, RFQ invitation, and RFQ closing reminders currently call the central `MailService` SMTP transport directly; redesigning their delivery semantics is outside this change, and they now share its branded renderer and validation. The email-outbox worker remains the sole outbox SMTP dispatcher.

The renderer is intentionally dependency-light and introduces no package dependency. Preview tooling must bind to loopback and must never call SMTP.
