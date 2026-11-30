# Production Release Readiness — Fixed Plans and Bundled Procurement

## Decision: NO-GO for production billing enablement or Procurement entitlement cutover

The single Core billing architecture and public plan-selection journey are in place. Plan creation is restricted to Basic/Business/Enterprise and the approved plan-to-tier resolver is implemented and unit-tested. Procurement authorization still uses preserved legacy records because the current schema does not represent `DIAMOND` and tier limits/legacy precedence remain undefined. Fresh checks on 2026-10-26: backend TypeScript/build, Prisma validation, frontend lint/build, backend suite (169 passed, 8 database cases skipped), and public plan browser tests (2 passed). Authenticated Buyer/Platform tests skipped for missing synthetic states.

## Remaining release gates

- Confirm actual Basic/Business/Enterprise plan inventory and approved feature/limit/price records through authorized environment read-only review. Repository seed currently includes Business and Enterprise, not Basic.
- Approve effective commercial prices/intervals, trial enrollment and duration, tax, invoice ownership, renewal/grace, cancellation and support commitments.
- Additive reviewed persistence for `DIAMOND`, plus approved quotas/catalogs/vendor visibility/offer behavior and compatibility precedence.
- Read-only legacy cohort inventory, customer communication, data retention, audit and rollback procedure.
- Resolve unknown deployment state of the destructive Procurement migration by inspecting each environment ledger/dependencies/backups before deployment; do not rewrite an already-deployed migration.
- Run the eight DB-backed billing tests against an isolated migrated PostgreSQL database.
- Run authenticated Buyer and Platform Admin E2E using synthetic test identities and an isolated backend; run responsive/accessibility and role-separation coverage.
- Obtain explicit approval for Razorpay test-mode rehearsal and keep live mode separately disabled.
- Apply and verify any approved additive migration through standard deployment review; no migration was applied here.

## Safe now

The public catalog can safely show active backend plan definitions and approved prices/terms. Buyer checkout remains fail-closed when any required commercial/provider/entitlement gate is absent. No customer plan definition editor exists in the public journey. Legacy Procurement records and access are preserved. No production readiness, live charge, or deployment status is claimed.
