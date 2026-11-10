# Security and Tenancy Review — 2026-10-27

## Code-level findings

- Tenant context is enforced through `orgAls.mts` and `tenantPrisma.mts` for a defined list of organization-owned Prisma models. This is not database RLS. Child records without an organization column must be queried through an organization-scoped parent; the interceptor documentation explicitly leaves bare child-ID reads to caller discipline.
- Authenticated routers use authentication, buyer/vendor role requirements and route-specific permissions. Billing and platform admin operations have additional permission gates. JWT/session token-version and MFA code are present.
- File serving is behind authenticated access middleware; uploads use Multer, rate limiting, temporary files, scoped paths and an antivirus hook. The hook has fail-open branches when the binary is absent or scan errors; production malware-scanning assurance is not verified.
- Express uses Helmet, CORS resolution, rate limiting, request-log redaction and a raw-body capture for webhook verification. The Razorpay webhook route mounts before the JSON parser when explicitly enabled.
- Billing repository SQL includes organization predicates and checks provider payment/subscription identity, amount and currency before saving/activating. Entitlement activation has a separate policy gate.

## Executed evidence

The Phase 17 fresh-isolated backend suite passed **195/195** (2026-10-28). It includes selected tenant, auth, permission, webhook-signature, billing-scope, document ownership and input validation cases. `npm run test:release-gate` passed 6/6; migration safety passed 3/3. This is not an exhaustive route/IDOR, upload malware, CSRF, CORS, or full authenticated browser audit.

## Open security/operations items

1. Historical SMTP credential exposure incident remains unresolved; credentials were not inspected or used here. Rotate through the credential owner and review provider-side activity before release.
2. Exercise every child/document endpoint with cross-tenant IDs and test all role combinations. Current selected repository tests do not prove full coverage.
3. Verify production CORS/cookie/session settings, rate-limit behavior behind the real proxy, upload storage permissions/scanning, log retention and secret management against the live target.
4. Redis/shared Socket.IO state is absent from package dependencies; local in-memory rate limits and local uploads constrain multi-node deployment unless architecture changes.

No production target, credential, external mail service, or shared database was accessed.
