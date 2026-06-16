# RFQ Document Flow

Enterprise document workflow for Bidmi RFQs: per-RFQ requirements, server-side compliance gates, two-envelope visibility, and document lifecycle APIs.

## Buyer workflow

1. **Create RFQ** — On the Documents step, upload buyer package files and configure vendor submission requirements (required/optional, technical vs commercial when `requireTechnicalBid` is enabled).
2. **Publish** — Backend validates that every required `BUYER_PACKAGE` type has at least one matching `RfqAttachment`.
3. **Evaluate** — During `OPEN`, buyers see vendor **technical** documents when two-envelope mode is on; commercial documents and quote amounts stay sealed until close.

## Vendor workflow

1. **Review checklist** — `rfq.documentRequirements` (or `GET /bid/rfqs/:id/document-requirements`) shows required types and upload status.
2. **Upload files** — `POST /upload?entity=quotation` stores files; metadata is linked via `POST /bid/rfqs/:id/quotations/documents`.
3. **Save draft** — `POST /bid/rfqs/:id/quotations` with `asDraft: true`.
4. **Submit** — Same endpoint with `asDraft: false` after documents are linked; backend rejects finalize if required vendor types are missing.

```mermaid
sequenceDiagram
  participant Buyer
  participant API
  participant Vendor

  Buyer->>API: POST /rfqs (pricing + attachments + documentRequirements)
  Buyer->>API: POST /rfqs/:id/publish (validates buyer required docs)
  Vendor->>API: POST /upload?entity=quotation
  Vendor->>API: POST /rfqs/:id/quotations (draft JSON)
  Vendor->>API: POST /rfqs/:id/quotations/documents (link files)
  Vendor->>API: POST /rfqs/:id/quotations (finalize)
  Note over API: Block finalize if required vendor docs missing
  Note over API: Technical docs visible to buyer during OPEN
  Note over API: Commercial docs/pricing sealed until CLOSE
```

## API reference

| Method | Route | Description |
|--------|-------|-------------|
| GET | `/bid/rfqs/:id/document-requirements` | Checklist with `uploaded` per type (buyer + vendor) |
| POST | `/bid/rfqs/:id/quotations/documents` | Link uploaded file metadata (JSON or multipart) |
| DELETE | `/bid/rfqs/:id/quotations/documents/:docId` | Remove document (draft quotation only) |
| PUT | `/bid/rfqs/:id/quotations/documents/:docId/replace` | Supersede document with new file metadata |

Create RFQ accepts:

```json
{
  "documentRequirements": [
    {
      "documentType": "BOQ (Bill of Quantities)",
      "audience": "BUYER_PACKAGE",
      "isRequired": true,
      "isTechnical": false,
      "sortOrder": 0
    },
    {
      "documentType": "Commercial Proposal",
      "audience": "VENDOR_SUBMISSION",
      "isRequired": true,
      "isTechnical": false,
      "sortOrder": 1
    }
  ]
}
```

Submit failure (missing docs) returns HTTP 400:

```json
{
  "success": false,
  "message": "Missing required vendor submission documents",
  "missing": ["Commercial Proposal", "Compliance Certificate"]
}
```

## Two-envelope rules

When `requireTechnicalBid === true`:

| Viewer | Before CLOSE | After CLOSE / EVALUATION |
|--------|--------------|---------------------------|
| Buyer | Technical vendor docs + compliance; commercial docs and amounts hidden | All documents and amounts visible |
| Vendor | Own all documents | Own all documents |
| Other vendors | Never see others' docs | Never see others' docs |

`commercialUnsealedAt` is set when the buyer closes bidding. Activity feed records **Commercial envelope unsealed**.

## Supported file types

PDF, JPG, PNG, WEBP, DOC, DOCX, XLS, XLSX, ZIP — max 10 MB per file.

## Troubleshooting

| Symptom | Cause | Fix |
|---------|-------|-----|
| `No files received` on documents route | Multter expected multipart but client sent JSON only | Upload via `/upload` first, then POST JSON `{ fileUrl, documentType, displayName }` |
| Publish fails with `missing` array | Required buyer package types not attached | Upload files for each listed type on the RFQ |
| Submit fails with `missing` array | Vendor checklist incomplete | Upload and link all required vendor submission types |
| Buyer cannot see commercial PDFs during OPEN | Two-envelope mode active | Expected until bidding is closed |

## Options API

`GET /bid/options/rfq-form` includes:

- `buyerDocumentTypes`
- `vendorDocumentTypes`
- `defaultBuyerRequired`
- `defaultVendorRequired`

These replace hardcoded frontend-only document type arrays as the source of truth for Create RFQ defaults.

## Strict quotation submit checklist

Finalize (`asDraft: false`) is rejected unless all of the following pass **server-side** (UI validation mirrors this but cannot bypass it):

| Gate | Rule |
|------|------|
| RFQ status | Must be `OPEN` |
| Submission deadline | If set, current time must be before deadline |
| Bidding timer | If `ACTIVE`, must not be expired |
| Vendor invite | Vendor must be on the RFQ invite list |
| All lines priced | Every RFQ line id present with `unitPrice > 0` |
| Per-line warranty | Every line has `warrantyMonths >= 1` |
| Commercial terms | `deliveryLeadDays >= 1` and non-empty `paymentTerms` |
| Quote validity | If `quoteValidUntil` is sent, it must be in the future |
| Technical compliance | When `requireTechnicalBid`, `isTechnicallyCompliant === true` |
| Required documents | All required vendor submission types present among **active** docs |

Per-line commercial model:

- **Warranty** — `QuotationLine.warrantyMonths` (required on submit)
- **Brand offered** — optional `QuotationLine.brandOffered`
- **Delivery** — quote-level `Quotation.deliveryLeadDays` only (no per-line delivery days)
- **Quote validity** — optional `Quotation.quoteValidUntil`

Ranking auto-fill uses the **minimum line warranty** across a vendor quote when present.

## Active documents and replace chain

Only rows with `replacedById IS NULL` count as active for compliance checks and API list responses.

| Action | Policy |
|--------|--------|
| Add document | Allowed while RFQ `OPEN` and quotation `DRAFT` / `SUBMITTED` / `REVISED`; duplicate active type → HTTP 409 (use replace) |
| Replace document | Same as add; old row gets `replacedById`; prior file deleted from disk after DB commit |
| Delete document | **Draft quotation only**; file removed from disk |

Document type must match an RFQ `VENDOR_SUBMISSION` requirement when requirements are configured; unknown types return HTTP 400 with `allowedTypes`.

Local upload URLs (`/uploads/...`) receive a SHA-256 `checksum` when linked.

## Revision-friendly document policy

Vendors may **add or replace** documents while the RFQ remains `OPEN`, even after the quotation is `SUBMITTED` or `REVISED`. **Delete** stays draft-only. Pricing revisions follow the same OPEN window and deadline/timer gates as initial submit.
