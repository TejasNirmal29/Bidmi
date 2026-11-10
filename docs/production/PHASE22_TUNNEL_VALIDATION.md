# Phase 22 — Tunnel Validation

Target: `https://txpsm68n-5000.inc1.devtunnels.ms/api/v1/billing/webhooks/razorpay`.

| Check | Result | Evidence |
|---|---|---|
| Local Dev Tunnel config/CLI | UNAVAILABLE | No usable `devtunnel` CLI or local tunnel configuration metadata found |
| Forwarding target | NOT VERIFIED | Hostname suffix suggests port 5000, not authoritative forwarding evidence |
| Port 5000 owner | BID MI development Node API (Phase 21 inspection: PID 18168) | Process command was `node --import=tsx src/index.mts`, launched from backend; left untouched |
| Intended listener on 51000 | Guarded local API when started | Dynamically selected local ports changed to 51001 when 51000 was unavailable; runner verified `bidmi_phase14_local` and 80 migrations |
| Route | Conditional POST route exists | `/api/v1/billing/webhooks/razorpay`, mounted only with explicit approved Test Mode ingress |
| HTTPS/public reachability | NOT TESTED | No public tunnel request was made |
| Tunnel access policy/expiry | NOT VERIFIED | Not available from local configuration; no operator dashboard inspected |
| Raw body/signature | IMPLEMENTED LOCALLY | Route uses `express.raw` before global JSON parsing; required signature and event ID; timing-safe HMAC validation |
| Current runtime ingress | DISABLED | Guarded app keeps provider/webhook and entitlement activation disabled |

The tunnel URL's `-5000` hostname convention is not proof of a forwarding target. The process currently associated with local port 5000 is the development API, not the guarded isolated API. Even if the tunnel forwards to it, current configuration does not mount the webhook. The guarded isolated API is on the local Phase 14 service-selected port, and it is also webhook-disabled. No unrelated process, tunnel, firewall, or proxy was modified.

Before configuration: operator must confirm tunnel identity, target port, expiry, access policy, and that the intended isolated API is the only public application surface. Then, under separate authorization, verify public HTTPS and signed webhook delivery. Do not use a frontend health check or GET response as webhook proof. See `PHASE21_DEVTUNNEL_VERIFICATION.md` for route security details.
