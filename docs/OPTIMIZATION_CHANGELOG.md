# Optimization & Hardening Changelog (June 2026)

This document summarizes production-readiness improvements applied across frontend, backend, deploy, and realtime layers.

## Critical fixes

| Area | Change |
|------|--------|
| RTK Query | Registered missing cache tag types: `Approvals`, `VendorAwards`, `VendorEvaluationResults` |
| CSS layout | Defined `--footer-height`, `--hf-height`; fixed header padding using wrong variable |
| Deploy | Database migrations run **before** full stack start (database → migrate → all services) |
| PlatformConfig | Bootstrap row (`id=1`) ensured on backend startup via `platformConfigRepository.ensureRow()` |
| Negotiation chat | Socket rooms join **active thread only** (prevents fan-out and duplicate refetches) |
| Negotiation dupes | Prior fix retained: optimistic + socket dedupe in `NegotiationThreads` |

## Performance

| Area | Change |
|------|--------|
| Socket bridge | Debounced RFQ invalidation (~400ms); negotiation messages invalidate negotiations only |
| Buyer Bid Detail | Tab-lazy queries: audit logs, bid rounds, round compare, negotiations |
| RFQ detail select | Removed embedded `auditLogs`; lighter `QUOTATION_IN_RFQ_SELECT` (no snapshot history) |
| Vendor invitations | `pending` filter paginated in SQL (`quotations.none`) instead of in-memory slice |
| DB | Migration `20260614180000_perf_indexes` for notification listing indexes |

## Security & ACL

| Area | Change |
|------|--------|
| Upload access | Buyer access to vendor documents requires vendor record to exist |
| Vendor documents | `VIEWER` buyers blocked from document management |

## UX & navigation

| Area | Change |
|------|--------|
| Notifications | `resolveNotificationActionUrl()` normalizes deep links for react-router |
| PageShell | Optional breadcrumb trail; used on Buyer Bid Detail |
| Design tokens | Spacing, radius, border, muted text CSS variables in `global.css` |

## Infrastructure

| Area | Change |
|------|--------|
| Nginx | Added `infra/nginx/snippets/rate-limit-zones.conf`; deploy copies and includes in `nginx.conf` |

## Verification

Run before deploy:

```bash
cd backend && npm run typecheck
cd frontend && npm run build
```

Smoke-test paths:

1. Buyer login → All Bids → RFQ detail tabs (overview, evaluation, negotiations, audit)
2. Vendor login → Invitations (pending filter) → submit quotation → negotiation message (single bubble)
3. Notification bell → click item → correct route
4. Upload/download vendor document as buyer and vendor

## Remaining follow-ups (lower priority)

- Split large view components (`BidDetail`, `CreateBid`) into tab modules
- Async export jobs for large report downloads
- Redis adapter for Socket.IO if scaling to multiple backend replicas
- Full shared-contract adoption for all DTOs/enums
- Create RFQ draft autosave
