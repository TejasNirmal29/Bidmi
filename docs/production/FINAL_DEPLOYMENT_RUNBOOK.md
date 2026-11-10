# Final Deployment Runbook (Gate Template)

**Deployment authorization: NOT GRANTED.** This document is a pre-deployment checklist, not an instruction to deploy now.

1. Resolve the destructive Procurement migration and compatibility plan; inspect the exact target migration history and checksum in the intended environment.
2. Obtain commercial approval for plan prices, quotas, taxes, invoice ownership, trial/renewal/grace/cancellation policy, and feature entitlements. Preserve the fixed plan mapping: TRIAL→TRIAL, BASIC→SILVER, BUSINESS→GOLD, ENTERPRISE→DIAMOND.
3. Resolve the documented SMTP credential incident: rotate exposed credentials, audit provider access, verify secret storage, and record evidence without exposing secret values.
4. Obtain explicit Razorpay test-mode approval and verify test-only credentials in an isolated environment. Live credentials and charges remain prohibited absent separate authorization.
5. Verify environment-specific backups and restore, immutable retention, rollback procedures, webhook delivery/replay, alerting, monitoring, HTTPS, Nginx, CORS/cookies, rate limiting, scheduled jobs, and deployment health checks.
6. Run full API/tenant/security tests and authenticated business-workflow E2E on a disposable release candidate, then obtain independent sign-offs.
7. Confirm a clean reviewed commit and approved change window. Deploy only through the established change process; this agent has not deployed or migrated shared systems.

Rollback must use a verified environment-matched restore or reviewed forward correction. Do not assume that reverting application code reverses a schema/data migration.
