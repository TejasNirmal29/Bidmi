// src/modules/upload/upload.dto.mts
//
// ─── DTO EXAMPLES ─────────────────────────────────────────────────────────────
//
// These are the DTO schemas for each entity's file attachment payload.
// The `fileUrl` field in every DTO MUST come from POST /api/uploads.
// Use fileUrlField() — it rejects any URL that wasn't produced by our upload route.
//
// ─── Workflow ─────────────────────────────────────────────────────────────────
//
//   1. Frontend: POST /api/uploads?entity=rfq  (multipart, field "files")
//      ← receives: { url: "/uploads/rfq/2026/06/13/14/rfq-xxx.pdf", urls: [...] }
//
//   2. Frontend: POST /api/rfqs/:rfqId/attachments  (JSON)
//      body: { fileUrl: "/uploads/rfq/...", displayName: "Spec sheet", ... }
//
//   3. Controller passes body through the DTO schema below → saved to DB
//
//   4. GET response includes fileUrl → frontend renders:
//        <a href={fileUrl}>Download</a>    ← works because Express static serves /uploads/
//
// ─────────────────────────────────────────────────────────────────────────────

import { z } from "zod";
import { fileUrlField, optionalFileUrlField } from "@/utils/fileUrl.mts";

// ── RFQ Attachment ────────────────────────────────────────────────────────────
// Stored in rfq_attachments.fileUrl

export const CreateRfqAttachmentDto = z.object({
  fileUrl:       fileUrlField(),
  displayName:   z.string().min(1).max(200),
  documentType:  z.string().min(1).max(80),   // e.g. "TECHNICAL_SPEC", "SCOPE_OF_WORK"
  mimeType:      z.string().max(100).optional(),
  fileSizeBytes: z.number().int().positive().optional(),
});
export type CreateRfqAttachmentDto = z.infer<typeof CreateRfqAttachmentDto>;

// ── Quotation Document ────────────────────────────────────────────────────────
// Stored in quotation_documents.fileUrl

export const CreateQuotationDocumentDto = z.object({
  fileUrl:       fileUrlField(),
  displayName:   z.string().min(1).max(200),
  documentType:  z.string().min(1).max(80),   // e.g. "COMMERCIAL_BID", "TECHNICAL_BID"
  isTechnical:   z.boolean().default(false),
  mimeType:      z.string().max(100).optional(),
  fileSizeBytes: z.number().int().positive().optional(),
});
export type CreateQuotationDocumentDto = z.infer<typeof CreateQuotationDocumentDto>;

// ── Vendor Document ───────────────────────────────────────────────────────────
// Stored in vendor_documents.fileUrl  (GST cert, registration, etc.)

export const CreateVendorDocumentDto = z.object({
  fileUrl:       fileUrlField(),
  displayName:   z.string().min(1).max(200),
  documentType:  z.string().min(1).max(80),   // e.g. "GST_CERTIFICATE", "PAN_CARD"
  mimeType:      z.string().max(100).optional(),
  fileSizeBytes: z.number().int().positive().optional(),
  expiresAt:     z.coerce.date().optional(),
});
export type CreateVendorDocumentDto = z.infer<typeof CreateVendorDocumentDto>;

// ── Purchase Order Document ───────────────────────────────────────────────────
// Stored in purchase_order_documents.fileUrl

export const CreatePoDocumentDto = z.object({
  fileUrl:       fileUrlField(),
  displayName:   z.string().min(1).max(200),
  documentType:  z.string().min(1).max(80),   // e.g. "SIGNED_PO", "DELIVERY_CHALLAN"
  mimeType:      z.string().max(100).optional(),
  fileSizeBytes: z.number().int().positive().optional(),
});
export type CreatePoDocumentDto = z.infer<typeof CreatePoDocumentDto>;

// ── Negotiation Message Attachment ────────────────────────────────────────────
// Stored in negotiation_messages.attachmentUrl  (optional single file)

export const NegotiationMessageAttachmentDto = z.object({
  attachmentUrl: optionalFileUrlField(),
  messageText:   z.string().min(1).max(5000),
});
export type NegotiationMessageAttachmentDto = z.infer<typeof NegotiationMessageAttachmentDto>;
