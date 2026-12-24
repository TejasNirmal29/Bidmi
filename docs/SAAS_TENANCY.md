# SaaS tenancy — deploy runbook

Short checklist after pulling multi-tenant schema changes (Plans + Organizations; PlatformConfig removed).

Also see [infra/FIRST_DEPLOY.md](../infra/FIRST_DEPLOY.md) for host bootstrap.

## 1. Migrate

```bash
cd backend
npx prisma migrate deploy
```

Includes isolation hardening: `BudgetTransaction.organizationId`, GST/PAN org-scoped unique indexes, line uniques, hot-path indexes.

## 2. Env (platform operator)

Set before seeding (required outside development; seed has safe defaults in `NODE_ENV=development`):

| Variable | Purpose | Dev default |
| --- | --- | --- |
| `PLATFORM_SA_EMAIL` | Platform super-admin login email | `platform@bidmi.local` |
| `PLATFORM_SA_PASSWORD` | Platform super-admin password | `Platform@1234` |
| `SMTP_*` / `MAIL_FROM_*` | Transactional email (required in prod) | — |
| `SENTRY_DSN` | Optional APM | unset = disabled |

Buyer/vendor seed passwords still use `SEED_*` vars as before. Full inventory: `backend/.env.example`.

**Production seed:** CI migrate does **not** seed. Either run seed with `ALLOW_PRODUCTION_SEED=true`, or create the first plan/org via Platform UI after creating a platform SA manually.

## 3. Seed

```bash
cd backend
npx prisma db seed
```

Seed upserts:

- Plans `BUSINESS` and `ENTERPRISE`
- Organization `Iravya Enterprises Ltd` on BUSINESS (stable UUID `01900000-0000-7000-8000-000000000010`)
- `PLATFORM_SUPER_ADMIN` with `organizationId = null` (must complete MFA on first login)
- Buyer/vendor users and vendors scoped to the default org

## 4. Smoke

1. **Platform login** — `PLATFORM_SA_*` then MFA enroll/verify (required).
2. **Buyer login** - use the seeded admin/staff email and password; choose an organization if the credentials match more than one account.
3. **Vendor login** - use the seeded vendor email and password; choose an organization if needed.

If the API boots with “No organizations provisioned”, migrate + seed were not applied.

## 5. Isolation notes

- Primary keys use **UUID** (`@default(uuid(7))`); Zod request params validate `z.uuid()`. Seeded BUSINESS/ENTERPRISE plans and the default organization use fixed UUIDs (see migration `20260827140000_cuid_to_uuid`).
- ALS + `tenantPrisma` **fail closed** without org context; use `prismaUnscoped` for auth, platform, jobs, audit/notify helpers.
- Plan features are enforced on API routes and fail-closed in the FE (`hasPlanFeature` requires explicit `true`).
- Uploads: attach only uploader-owned `fileUrl`s; download via `Authorization: Bearer` (no `?access_token=`).
- Multi-instance: mount shared storage at `UPLOAD_BASE_DIR` (or object storage) before horizontal scale.

## 6. Feature enforcement matrix

| Feature key | Gated |
| --- | --- |
| `rfq` | RFQ routes |
| `bidSubmission` | Quotation routes |
| `vendorPortal` | Vendor directory / vendor portal |
| `purchaseOrders` | PO list/get/mutations |
| `negotiations` | Negotiation list/messages |
| `budget` / `auditLogs` / `advancedAnalytics` | Module routers |
| `mfa` | MFA setup (org plans) |

## 7. Organization soft-delete and retention

- Organizations use **`deletedAt` / `deletionReason`** (soft-delete). Platform: `POST …/organizations/:id/soft-delete` and `…/restore`.
- Soft-delete sets `status = SUSPENDED` and replaces `deletionReason` (does not append). Prior billing notes stay in AuditLog. It also **revokes sessions** (bump `tokenVersion` + delete `UserSession` rows for all org users), same as suspend. **Do not delete `EntityCounter` rows** on soft-delete — coded RFQ/QUO/PO rows remain, and wiping counters would reset sequences to 1 after restore (duplicate-code risk).
- **Slug policy (Option A):** soft-delete renames `slug` to `{slug}-deleted-{first8HexOfOrgId}` so the original slug can be reused on create. Restore reclaims the original slug when free; otherwise keeps the suffixed slug.
- **Restore** clears `deletedAt` + `deletionReason` but **leaves `SUSPENDED`**. Call **activate** for ACTIVE. Sessions are not restored — users re-authenticate after activate.
- **Auth status codes (deliberate):** soft-deleted orgs are rejected with **404** (“Organization not found”), same as an unknown slug — so callers cannot infer that a tenant used to exist. Live orgs with `status = SUSPENDED` (not soft-deleted) still get **403** with an explicit suspension message. Do not treat soft-delete as “same class as suspended” for HTTP status.
- **Login exception:** buyer/vendor login remaps that soft-delete **404** to **401** invalid credentials at `orgIdForLogin`, so login status codes do not leak tenant existence. That remap is intentional and does not change the general soft-delete → 404 rule for authenticated/org-resolution paths.
- **Platform UI:** soft-delete/restore/`includeDeleted` is **API-only** this pass. The platform frontend still has suspend/activate only; wiring soft-delete into Organizations UI is a follow-up.
- Live tenancy must use **`activeOrganizationWhere` / `mergeActiveOrgWhere`** on Organization reads (`orgGuard.mts`). Platform “include deleted” paths must be explicitly named (`includeDeleted` query or `includeDeletedOrganization` comment). Cron jobs (`biddingTimer`, `priceRevisionExpiry`) filter `organization.deletedAt: null` so soft-deleted tenants are not mutated or notified.
- Child rows without `organizationId` (bid rankings, price revisions, documents, timers, messages, lines) must use a **parent org predicate** on request paths (`rfq: { organizationId }` / pre-check parent). See BIDMI-TENANT-1.
- Financial org FKs (`Vendor`, `Rfq`, `Quotation`, `Negotiation`, `PurchaseOrder`, `DepartmentBudget`, `BudgetTransaction`, `User`) use **`ON DELETE RESTRICT`**. `EntityCounter` and `Notification` stay Cascade; `AuditLog` stays SetNull.
- **Hard-purge** (future, after retention window): delete leaf→root (sessions, notifications, vendor members, documents, lines, then POs/quotations/…, then users, then organization). Do **not** delete `User` or `Organization` first — User cascades to sessions/members/notifications.

### Actor FK migration dry-run (ops prerequisite — not yet run against staging/prod)

**Outstanding before applying `20260907140000_actor_user_fks` on staging or production:** run the orphan counts below against that environment’s dataset and record the results. This has **not** been validated against real data yet — the SQL is a pre-deploy checklist, not a completed check.

Count orphans:

```sql
SELECT 'rfq_attachments' AS t, count(*) FROM rfq_attachments WHERE "uploadedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "uploadedById")
UNION ALL
SELECT 'quotation_documents', count(*) FROM quotation_documents WHERE "uploadedByUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "uploadedByUserId")
UNION ALL
SELECT 'purchase_order_documents', count(*) FROM purchase_order_documents WHERE "uploadedByUserId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "uploadedByUserId")
UNION ALL
SELECT 'department_budgets', count(*) FROM department_budgets WHERE "createdById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "createdById")
UNION ALL
SELECT 'price_revisions', count(*) FROM price_revisions WHERE "requestedById" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.id = "requestedById");
```

**Apply order in the migration (not the naive plan order):** for `price_revisions.requestedById` specifically — **`DROP NOT NULL` first**, then orphan `UPDATE … SET col = NULL`, then `ADD CONSTRAINT`. You cannot null orphans while the column is still `NOT NULL`. The other four actor columns were already nullable, so only this column needs the drop-before-update step. Migration `20260907140000_actor_user_fks` follows that order.

If this pattern recurs, extract a reusable count script.

## 8. Deferred hardening

| Item | Status |
| --- | --- |
| Bank field encryption at rest | Follow-up (key ADR + migration) |
| Postgres RLS | Follow-up (session vars + policies) |
| Platform FE soft-delete / restore / `includeDeleted` | Follow-up FE pass (API-only today) |
| Orphan dry-run on staging/prod | Ops prerequisite before migrate deploy (not yet run) |
| Confirm NODE_ENV on live API (BIDMI-OPS-1) | Ops smoke |
