# Iravya Procurement integration contract

Bidmi owns the customer organization, requester, approval, and request history. The separately licensed add-on is configured by a platform administrator at a company's platform record. The plan controls status, service tier, monthly request allowance, and exactly one industry catalog for the organization. Requesters do not select an industry; the configured catalog supplies the category and item choices.

## Bidmi to RIPL

Configure these backend environment variables after the Racca receiver is deployed:

- `RIPL_PROCUREMENT_WEBHOOK_URL`: Racca's idempotent request receiver URL.
- `RIPL_PROCUREMENT_WEBHOOK_SECRET`: random shared server-to-server secret of at least 32 characters; store in a secret manager on both systems and never expose it to the browser.
- `BIDMI_PUBLIC_API_URL`: public origin for Bidmi, used to build authenticated attachment-download links.

For the configured production domains, set Bidmi's webhook URL to `https://crm.raccainfotech.com/api/v1/iravya-procurement/webhook` and its public API origin to `https://bidmi.raccainfotech.com`. Set Racca's `BIDMI_API_BASE_URL` to `https://bidmi.raccainfotech.com/api/v1`. Generate a dedicated production shared secret and add the exact same value to Bidmi's `RIPL_PROCUREMENT_WEBHOOK_SECRET` and Racca's `IRAVYA_PROCUREMENT_SHARED_SECRET` in both deployment secret stores. Do not reuse the local development secret.

For GitHub Actions deployments, add that same secret to the production environment in both repositories. Generate a 64-character hex secret with `openssl rand -hex 32`; set it as `RIPL_PROCUREMENT_WEBHOOK_SECRET` in Bidmi and `IRAVYA_PROCUREMENT_SHARED_SECRET` in Racca. Both workflows validate its format. Bidmi's workflow defaults the webhook URL and public origin to the production URLs above; optional repository variables with the same names can override them. Racca's workflow requires `BIDMI_API_BASE_URL` and rejects a non-HTTPS value. Neither side puts the secret in frontend configuration.

Bidmi's production deployment runs an internal ClamAV daemon and routes file scans to it over the private backend Docker network. Its API waits for ClamAV health before starting and rejects uploads if scanning is unavailable. ClamAV needs at least 3 GiB RAM according to the upstream Docker documentation; confirm the host has enough memory for it alongside both applications and databases before deploying. The daemon port is not published to the host.

After a procurement administrator approves a request, Bidmi posts a JSON payload to the configured receiver. Headers:

- `Idempotency-Key`: unique random delivery ID.
- `X-Iravya-Timestamp`: Unix seconds.
- `X-Iravya-Signature`: lowercase hex HMAC-SHA256 of `<timestamp>.<idempotency key>.<HTTP method>.<exact URL path and query>.<body>` using the shared secret. For file uploads, sign the SHA-256 file digest in place of the body.

Both receivers reject stale timestamps older than five minutes, compare signatures in constant time, and record delivery IDs in the same database transaction as the callback's mutation. On success Racca returns JSON containing `requestId`, its durable RIPL request reference. Bidmi stores this as `riplRequestId`.

The payload has `schemaVersion`, `source`, `requestId`, `requestCode`, customer and requester summaries, and a `request` object containing title, industry, description, delivery location, needed-by date, urgency, available offer tiers captured for this request, item rows, attachments, and approval time. Later subscription changes apply to new requests and do not change a request already sent to Racca.

Attachment records contain a `downloadUrl`, display name, MIME type, and byte size. Racca downloads a file with the timestamp, unique delivery ID, and HMAC headers (signing the GET path and query with an empty body) from:

`GET /api/v1/bid/iravya-procurement/ripl/{bidmiRequestId}/attachments/{attachmentId}`

The download route only serves attachments belonging to that request and returns private, non-cacheable content.

When the customer selects an offer, Bidmi posts the selection to `{RIPL_PROCUREMENT_WEBHOOK_URL}/{riplRequestId}/selection`, with the same signed headers and a fresh unique delivery ID. The JSON body contains `requestId`, `requestCode`, `selectedTier`, and `selectedAt`.

## RIPL to Bidmi

Racca posts offers to:

`POST /api/v1/bid/iravya-procurement/ripl/{bidmiRequestId}/offers`

Sign the HTTP method, exact URL path and query, and exact JSON body using the same timestamp, unique delivery ID, and HMAC headers. The body is:

```json
{
  "offers": [
    {
      "tier": "L1",
      "price": 10000,
      "currency": "INR",
      "serviceDetails": "Included service scope",
      "followUpDetails": "Follow-up included",
      "responseTarget": "48 hours",
      "exclusions": "Optional exclusions",
      "validUntil": "2026-11-30T18:29:59.000Z",
      "proposalUrl": "Optional proposal reference"
    }
  ]
}
```

Bidmi checks the customer's subscription tier before accepting offers: Trial and Silver allow L1, Gold allows L1/L2, and Platinum allows L1/L2/L3. Reposting an offer for the same tier updates it.

Racca posts lifecycle changes to:

`POST /api/v1/bid/iravya-procurement/ripl/{bidmiRequestId}/status`

Use the same signed headers and a body of `{ "status": "IN_PROGRESS" }` or `{ "status": "COMPLETED" }`. Bidmi accepts `IN_PROGRESS` only after an offer is selected, and `COMPLETED` only after the request is in progress.

## Request and response lifecycle

`DRAFT → PENDING_APPROVAL → APPROVED → SENT_TO_RIPL → RESPONSE_RECEIVED → OFFER_SELECTED → IN_PROGRESS → COMPLETED`

Other customer-side outcomes are `CHANGES_REQUESTED` and `REJECTED`. Delivery failures are visible as `DELIVERY_FAILED`; a procurement administrator can retry. Racca must honor the idempotency key so a retry does not create duplicate inbox records.

Apply the webhook replay-protection migration in both backends before enabling delivery. Production endpoint URLs must use HTTPS. For local development, run the Bidmi backend on port `5000` and the Racca backend on port `5001` so both can run at once. Set Bidmi's `RIPL_PROCUREMENT_WEBHOOK_URL` to `http://localhost:5001/api/v1/iravya-procurement/webhook`, and set Racca's `BIDMI_API_BASE_URL` to `http://localhost:5000/api/v1`. Use `http://localhost:5000` for `BIDMI_PUBLIC_API_URL`. Set `RIPL_PROCUREMENT_WEBHOOK_SECRET` in Bidmi and `IRAVYA_PROCUREMENT_SHARED_SECRET` in Racca to the same random secret of at least 32 characters. The local Racca frontend runs on port `5175` and points to its backend on port `5001`. Start PostgreSQL and apply both projects' development migrations before starting the backends. Restart both backends after changing environment variables. The browser does not call the Racca webhook directly; both systems communicate from backend to backend.
