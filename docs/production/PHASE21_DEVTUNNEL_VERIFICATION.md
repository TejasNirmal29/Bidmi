# Phase 21 — Dev Tunnel Verification

## Verdict: NOT VERIFIED; DO NOT CONFIGURE RAZORPAY YET

Intended URL: `https://txpsm68n-5000.inc1.devtunnels.ms/api/v1/billing/webhooks/razorpay`.

Local listener inspection found a BID MI development API listening on port 5000 and the guarded isolated API on port 51000. The suffix in the hostname suggests a port-5000 tunnel, but no Dev Tunnel configuration/CLI metadata was available to verify the tunnel's actual target. The `devtunnel` CLI was unavailable. We did not make an external request to the supplied URL and cannot establish whether the URL is live, expired, or externally reachable. We did not change forwarding, networking, dashboard settings, or processes. Port 5000 was left untouched.

The source registers `POST /api/v1/billing/webhooks/razorpay` only when explicit Razorpay test approval enables the webhook runtime. It mounts before the global JSON parser and uses `express.raw({type: application/json})`. No user-authentication or CSRF middleware is applied to the provider callback; cryptographic signature verification and event-ID validation are mandatory. In the guarded runtime, the webhook route is not mounted.

The port-5000 development API and the port-51000 guarded API both currently have provider/webhook processing disabled. Thus, even if the tunnel forwards to 5000, the intended handler is not presently active there. Do not test using an HTTP GET or frontend health response as proof of webhook delivery.

## Exact operator/network checks before adding the URL to Razorpay

1. In the authorized Dev Tunnel configuration, confirm the tunnel ID, current URL, expiry/state, and exact local port target. Confirm whether it forwards to 5000 or 51000.
2. Confirm the backend process on that port is the intended isolated test backend, with only the webhook route enabled under explicit test approval. Do not repoint a tunnel or enable ingress without operator approval.
3. Verify from an authorized external network that HTTPS reaches the intended backend; test that unrelated admin, authentication, and database endpoints are not publicly exposed. Do not probe the public URL until authorized.
4. Confirm a signed test webhook reaches the raw-body route and that unsigned/invalid signatures are rejected. This requires explicit authorization for an external provider event; none was given.
5. Confirm the URL remains stable for the test window and is not expired before configuring it in Razorpay.

No proxy or port-forwarding process was started or changed by this review.
