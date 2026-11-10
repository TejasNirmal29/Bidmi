# Phase 23 — Tunnel and Webhook Validation

Updated 2026-10-28. Public tunnel was not probed and no tunnel or Dashboard configuration was changed.

## Findings

| Check | Finding |
|---|---|
| Supplied URL | `https://txpsm68n-5000.inc1.devtunnels.ms/api/v1/billing/webhooks/razorpay` is user-supplied; reachability, expiry, owner, region and access policy are unverified. |
| Local listener | Port 5000 is owned by an existing Node development app (PID 18168); leave it untouched. Guarded backend listener on 51000 was observed (PID 16288). Frontend is 5174 (PID 13432). |
| Tunnel tool/config | No local `devtunnel` CLI or usable tunnel configuration/identity was found. A URL alone does not prove forwarding. |
| Port relation | The hostname label `-5000` does not prove a route to local 51000. Do not assume port remapping. No safe tunnel-target verification was possible locally. |
| Backend route | Source registers POST webhook handling before JSON parsing and uses raw request bytes for HMAC verification. Route is `/api/v1/billing/webhooks/razorpay`. |
| Access/flags | Guarded runtime has provider, webhook and entitlement bridge disabled. User authentication must not replace webhook signature authentication; signed route is independently guarded. No external anonymous-access policy was inspected or changed. |
| Signature/inbox | Raw-body HMAC-SHA256, required `X-Razorpay-Signature` and event ID, timing-safe comparison, durable idempotent inbox, and authoritative provider synchronization are implemented/tested locally. |
| Reachability/delivery | HTTPS reachability, Razorpay delivery history and authenticated test event receipt are not verified. |

## Safe next step (requires approval)

First have the tunnel owner identify the exact tunnel ID, port list, expiry and access policy using the authenticated Dev Tunnels tooling. If that verified tunnel needs to expose the local 51000 backend, and network exposure is explicitly approved, the conditional local-port command is:

```powershell
devtunnel port create <verified-tunnel-id> -p 51000 --protocol http
devtunnel host <verified-tunnel-id>
```

Do not execute this until the tunnel identity and exposure authorization are confirmed. Port 5000 must remain untouched. A tunnel URL associated with 51000 may be different (commonly its hostname includes `-51000`); obtain the actual generated URL and re-approve it before changing the Razorpay webhook URL. Do not configure the current `-5000` URL until forwarding is verified. Provider webhook ingress may require public access; do not enable anonymous access broadly without a reviewed minimal-exposure policy. No external request was made in this phase.

## Supported event selection

The local handler recognizes `subscription.authenticated`, `subscription.activated`, `subscription.charged`, `subscription.pending`, `subscription.halted`, `subscription.cancelled`, `subscription.completed`, `payment.authorized`, `payment.captured`, and `payment.failed`. Subscription lifecycle handling fetches authoritative provider state and applies tenant-mapped, duplicate-safe updates. Do not subscribe to `subscription.paused` or `subscription.resumed`: they are not supported by this application's current state machine. Enable only events the current handler can safely process, after authorized validation of current Razorpay account event availability.

| Event | Intended local treatment |
|---|---|
| subscription.authenticated | Reconcile provider subscription; authorization alone does not grant entitlement. |
| subscription.activated | Reconcile state and activate only if verified payment and internal approved-price/entitlement rules pass. |
| subscription.charged | Reconcile subscription and payment, persist payment idempotently, then apply approved entitlement policy. |
| subscription.pending | Keep pending; no paid entitlement. |
| subscription.halted | Reconcile and mark recovery/past-due state; no new entitlement. |
| subscription.cancelled | Reconcile cancellation and apply approved effective-date policy. |
| subscription.completed | Reconcile completed/expired lifecycle and stop renewal entitlement as policy dictates. |
| payment.authorized | Verify payment/subscription relationship and reconcile; authorization is not a captured charge. |
| payment.captured | Verify provider amount/currency/tenant relation, persist deduplicated payment and evaluate approved entitlement conditions. |
| payment.failed | Persist verified failure and expose recovery state; do not grant entitlement. |

Razorpay webhook validation requires an exact raw-body signature; neither source IP nor the Dev Tunnel is a substitute. Current and previous webhook-secret handling is bounded in configuration; the local environment has no previous secret configured.

Razorpay's documentation distinguishes Test Mode webhook delivery and describes subscription/payment events; validate the current account's event list and capabilities in Dashboard before selecting them. It also documents public webhook URL port constraints (80/443). Microsoft documents that Dev Tunnel ports forward to local ports and default access is private; enabling anonymous access is a separate exposure decision. References: [Razorpay subscription webhook events](https://axisbank-docs.razorpay.com/payments/subscriptions/plugins/woocommerce/webhook-events/), [Microsoft Dev Tunnels security](https://learn.microsoft.com/en-us/azure/developer/dev-tunnels/security), and [Microsoft Dev Tunnels CLI reference](https://learn.microsoft.com/en-us/azure/developer/dev-tunnels/cli-commands).
