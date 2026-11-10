# Phase 24 — Organization settings

## Status: IMPLEMENTED LOCALLY; PRESERVED DATABASE NOT MIGRATED

Buyer Settings now has an Organization tab backed by the existing tenant-scoped `/api/v1/bid/options/po-branding` GET/PATCH API. It edits company/legal name, type, website, contact, address, GSTIN, and billing email; links to team and billing settings; and explains that billing policy controls availability. Only `PROCUREMENT_ADMIN` can save. Billing email is redacted from lower-permission profile responses. Audit descriptions do not include submitted profile values.

An additive migration adds nullable `companyType` and `billingEmail` fields. It has been applied only in the fresh disposable backend test database. The preserved `bidmi_phase14_local` database was not migrated.

Verification: backend 200/200, typecheck, frontend lint, and production build passed. The latest mocked browser case was not run in this continuation; a prior real-API organization-settings browser check passed before these two fields were added.
