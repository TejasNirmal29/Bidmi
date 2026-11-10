# BID MI Architecture Review — 2026-10-27

## Scope and evidence boundary

Reviewed the active checkout at `J:\Iravya\Bidmi`, its manifests, frontend routing, backend module registry, Prisma schema/migrations, billing implementation, deployment scripts, and the newest Phase 16/release reports. The working tree was already extensively modified and included untracked product code and test evidence before this review; all such work was preserved. This is a source and local-test review. It is not a production-host inspection.

## System and dependency map

```mermaid
flowchart LR
  Browser[React 19 / Vite / React Router] -->|REST / Socket.IO| API[Express 5 API]
  API --> Auth[JWT, session rows, token version, MFA]
  API --> Tenancy[Organization ALS + Prisma interception]
  Tenancy --> PG[(PostgreSQL / Prisma 7 + pg adapter)]
  API --> Procurement[RFQ, quotation, negotiation, approval, PO, budget]
  API --> RIPL[Iravya Procurement integration]
  API --> Billing[Core billing domain + durable provider inbox]
  Billing -->|disabled by default; gated test mode| Razorpay[Razorpay REST / Checkout]
  API --> SMTP[Nodemailer / SMTP]
  API --> Files[Local filesystem uploads]
  API --> Jobs[In-process node-cron jobs]
  API --> Realtime[Socket.IO]
  CI[Node test runner / Playwright] --> API
  CI --> PG
```

## Verified architecture

- Frontend entry is `frontend/src/main.jsx`; `App.jsx` composes Redux Toolkit/persist, React Router, Ant Design, notification and Socket.IO contexts. Pages are lazy-loaded from `frontend/src/navigation` and `frontend/src/navigation/routes`.
- Backend entry is `backend/src/index.mts`, which imports `app.mts`; Express routes are assembled in `backend/src/modules/main.mts`. Runtime is Node 24, TypeScript ESM (`.mts`), Express 5, Prisma 7, PostgreSQL and `@prisma/adapter-pg`.
- Current source contains 54 frontend path declarations, 23 backend module directories, 20 route/router files, and 293 HTTP verb registration declarations under `backend/src/modules`. These are source counts, not counts of unique user-visible workflows.
- Database tenant context is `AsyncLocalStorage` plus Prisma model interception for selected organization-owned models. Raw SQL repositories add explicit organization predicates. This is not PostgreSQL row-level security. Child tables without `organizationId` require parent-scoped joins/predicates.
- Authentication code uses JWT claims, persisted sessions, token-version revocation, MFA, and role/permission middleware. Production behavior still requires live configuration and session-lifecycle evidence.
- Billing has a separate Core subscription ledger, approved-plan/price checks, provider-operation records, durable webhook inbox/leases, payment rows and audit history. The entitlement bridge is separately gated; Procurement stays under Core ownership.
- Scheduled work uses in-process `node-cron`; uploads are on local disk; realtime uses Socket.IO. No Redis/BullMQ dependency was found in the manifests. These choices require single-node or shared-state review before horizontal scaling.

## Current verification

- `backend`: isolated full test run **190 passed, 0 failed, 0 skipped**; Prisma validation, TypeScript check and build passed.
- `frontend`: configured ESLint and production build passed. Vite reports the existing `__dirname` config-loader warning.
- Migration safety policy: **3/3**; release-gate policy: **6/6**.
- Existing Phase 13 evidence artifact records **24/24** synthetic populated migration/restore scenarios. Two new attempts in this session stopped before scenario 1 with loopback `EACCES`; see `DATABASE_MIGRATION_SAFETY.md`.
- The UI runner started Vite on loopback but did not reach a Playwright test; its command was stopped after no output. The guarded persistent local stack also did not reach application startup. Do not treat earlier Phase 16 browser evidence as a current rerun.

## Release boundary

No external Razorpay request, SMTP send, shared database operation, shared infrastructure change, deployment, customer charge, or entitlement activation was performed. Decision remains **LOCAL NOT READY / PRODUCTION NO-GO**.
