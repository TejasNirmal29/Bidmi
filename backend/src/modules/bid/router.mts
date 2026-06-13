// src/modules/bid/router.ts
// ─────────────────────────────────────────────────────────────────────────────
// Bid module — all RFQ, quotation, negotiation, clarification, price-revision,
// bid-ranking, purchase-order, vendor-dashboard and audit-log routes.
//
// Mount point (app.ts):
//   app.use("/api/v1", bidRouter);
//
// Conventions:
//   • authenticate      — verifies JWT, populates req.user (JWTPayload)
//   • requireBuyer      — actorType === "BUYER"
//   • requireVendor     — actorType === "VENDOR" && vendorId present
//   • requirePermission — buyer permission level guard (additive: ADMIN always passes)
//   • requireAdmin      — isSystemAdmin flag guard
//
// Permission levels (ascending access):
//   VIEWER < PROCUREMENT_STAFF < PROCUREMENT_ADMIN
//
// Route ownership:
//   Buyer-only  → authenticate + requireBuyer  (+ requirePermission where needed)
//   Vendor-only → authenticate + requireVendor
//   Both        → authenticate only (controller/service enforces role split)
// ─────────────────────────────────────────────────────────────────────────────

import { Router } from "express";

import {
  authenticate,
  requireBuyer,
  requireVendor,
  requirePermission,
  requireAdmin,
} from "@/middlewares/authMiddleware.mts";

import {
  rfqController,
  quotationController,
  negotiationController,
  clarificationController,
  priceRevisionController,
  bidRankingController,
  purchaseOrderController,
  vendorDashboardController,
  auditLogController,
  vendorDirectoryController,
} from "./controller.mts";

const router = Router();

// ─────────────────────────────────────────────────────────────────────────────
// RFQ — buyer side
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /rfqs
 * List all RFQs visible to the authenticated buyer.
 * Scoped by role: VIEWER/STAFF/ADMIN see all; lower roles see own only.
 *
 * Query: page, limit, status, category, search, fromDate, toDate
 */
router.get(
  "/rfqs",
  authenticate,
  requireBuyer,
  rfqController.listRfqs,
);

/**
 * POST /rfqs
 * Create a new RFQ as DRAFT.
 * Body: CreateRfqDto — title, category, requestingDept, invitedVendorIds[],
 *       lineItems[], submissionDeadline, currency, …
 *
 * VIEWER cannot create (service-layer guard).
 */
router.post(
  "/rfqs",
  authenticate,
  requireBuyer,
  rfqController.createRfq,
);

/**
 * GET /rfqs/:id
 * Full RFQ detail.
 * Buyers see everything; vendors see their own quotation only when blindBidding=true.
 * Vendor access validates that they are in the invitedVendors list.
 */
router.get(
  "/rfqs/:id",
  authenticate,
  rfqController.getRfq,
);

/**
 * PATCH /rfqs/:id
 * Update RFQ metadata. Only allowed when status = DRAFT.
 * PROCUREMENT_STAFF may only update their own RFQs.
 * Body: UpdateRfqDto — any subset of editable fields
 */
router.patch(
  "/rfqs/:id",
  authenticate,
  requireBuyer,
  rfqController.updateRfq,
);

/**
 * POST /rfqs/:id/publish
 * Transition DRAFT → PUBLISHED. Notifies all invited vendors.
 * Requires: at least one line item and one invited vendor.
 * Permission: PROCUREMENT_STAFF or PROCUREMENT_ADMIN
 */
router.post(
  "/rfqs/:id/publish",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  rfqController.publishRfq,
);

/**
 * POST /rfqs/:id/open
 * Transition PUBLISHED → OPEN (start bidder countdown timer).
 * Body: empty {}
 */
router.post(
  "/rfqs/:id/open",
  authenticate,
  requireBuyer,
  rfqController.openBidding,
);

/**
 * POST /rfqs/:id/reopen
 * Reopen bidding from EVALUATION or CLOSED.
 * Body: ReopenBiddingDto — durationValue, durationUnit (HOURS|DAYS)
 * Permission: PROCUREMENT_STAFF or PROCUREMENT_ADMIN
 */
router.post(
  "/rfqs/:id/reopen",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  rfqController.reopenBidding,
);

/**
 * POST /rfqs/:id/evaluate
 * Transition OPEN → EVALUATION. Closes the bidder timer.
 * Body: empty {}
 */
router.post(
  "/rfqs/:id/evaluate",
  authenticate,
  requireBuyer,
  rfqController.moveToEvaluation,
);

/**
 * POST /rfqs/:id/award
 * Transition EVALUATION → AWARDED. Notifies winning vendor.
 * Body: AwardRfqDto — vendorId, awardNotes?
 * Permission: PROCUREMENT_STAFF or PROCUREMENT_ADMIN
 */
router.post(
  "/rfqs/:id/award",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  rfqController.awardRfq,
);

/**
 * POST /rfqs/:id/cancel
 * Cancel the RFQ at any stage before CLOSED.
 * Body: CancelRfqDto — reason?
 * Permission: PROCUREMENT_ADMIN only
 */
router.post(
  "/rfqs/:id/cancel",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_ADMIN"),
  rfqController.cancelRfq,
);

/**
 * POST /rfqs/:id/invite-vendor
 * Add a vendor to an existing RFQ (after initial creation).
 * Body: InviteVendorDto — vendorId
 * Not allowed when status is AWARDED, CLOSED, or CANCELLED.
 */
router.post(
  "/rfqs/:id/invite-vendor",
  authenticate,
  requireBuyer,
  rfqController.inviteVendor,
);

// ── RFQ line items ────────────────────────────────────────────────────────────

/**
 * PUT /rfqs/:id/line-items
 * Replace all line items on a DRAFT RFQ (full upsert — deletes existing first).
 * Body: UpsertRfqLineItemsDto — lineItems[]
 */
router.put(
  "/rfqs/:id/line-items",
  authenticate,
  requireBuyer,
  rfqController.upsertLineItems,
);

// ── RFQ attachments ───────────────────────────────────────────────────────────

/**
 * POST /rfqs/:id/attachments
 * Attach a buyer document to an RFQ (specs, BOQ, T&Cs, drawings).
 * Body: AddRfqAttachmentDto — documentType, displayName, fileUrl, …
 */
router.post(
  "/rfqs/:id/attachments",
  authenticate,
  requireBuyer,
  rfqController.addAttachment,
);

/**
 * DELETE /rfqs/:rfqId/attachments/:id
 * Remove an attachment. Only allowed on DRAFT RFQs.
 */
router.delete(
  "/rfqs/:rfqId/attachments/:id",
  authenticate,
  requireBuyer,
  rfqController.deleteAttachment,
);

// ─────────────────────────────────────────────────────────────────────────────
// QUOTATIONS — vendor side (submit/revise) + buyer read
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /rfqs/:rfqId/quotations
 * Submit or revise a quotation for an RFQ.
 * If vendor already has a quotation, this creates a new version (revision).
 * Body: SubmitQuotationDto — lines[], asDraft?, warrantyMonths?, paymentTerms?, …
 * Restricted to: vendors invited to the RFQ while status is OPEN or PUBLISHED.
 */
router.post(
  "/rfqs/:rfqId/quotations",
  authenticate,
  requireVendor,
  quotationController.submitQuotation,
);

/**
 * GET /quotations/:id
 * Get a single quotation by ID.
 * Vendors may only fetch their own. Buyers see all.
 */
router.get(
  "/quotations/:id",
  authenticate,
  quotationController.getQuotation,
);

/**
 * POST /rfqs/:rfqId/quotations/withdraw
 * Withdraw the vendor's quotation for a given RFQ.
 * Only allowed while bidding is open (status OPEN or PUBLISHED).
 * Body: WithdrawQuotationDto — reason?
 */
router.post(
  "/rfqs/:rfqId/quotations/withdraw",
  authenticate,
  requireVendor,
  quotationController.withdrawQuotation,
);

/**
 * POST /rfqs/:rfqId/quotations/documents
 * Attach a compliance/technical document to the vendor's quotation.
 * Body: AddQuotationDocumentDto — documentType, displayName, fileUrl, isTechnical?, …
 */
router.post(
  "/rfqs/:rfqId/quotations/documents",
  authenticate,
  requireVendor,
  quotationController.addDocument,
);

/**
 * GET /vendor/quotations
 * List all quotations submitted by the authenticated vendor.
 * Query: page, limit, status
 */
router.get(
  "/vendor/quotations",
  authenticate,
  requireVendor,
  quotationController.listMyQuotations,
);

// ─────────────────────────────────────────────────────────────────────────────
// NEGOTIATIONS — buyer opens, both sides send messages
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /rfqs/:rfqId/negotiations
 * Open a new negotiation thread for a vendor on an EVALUATION-stage RFQ.
 * Body: OpenNegotiationDto — vendorId, roundNumber?, openingMessage?
 * Buyer only.
 */
router.post(
  "/rfqs/:rfqId/negotiations",
  authenticate,
  requireBuyer,
  negotiationController.openNegotiation,
);

/**
 * POST /rfqs/:rfqId/negotiations/:id/messages
 * Send a message in an open negotiation thread.
 * Both buyer and vendor may post. Vendor access is scoped to their own thread.
 * Body: SendNegotiationMessageDto — messageText, attachmentUrl?
 */
router.post(
  "/rfqs/:rfqId/negotiations/:id/messages",
  authenticate,
  negotiationController.sendMessage,
);

/**
 * POST /rfqs/:rfqId/negotiations/:id/close
 * Close a negotiation thread with an outcome.
 * Body: CloseNegotiationDto — outcome (ACCEPTED|REJECTED|CLOSED), closingNote?
 * Buyer only.
 */
router.post(
  "/rfqs/:rfqId/negotiations/:id/close",
  authenticate,
  requireBuyer,
  negotiationController.closeNegotiation,
);

// ─────────────────────────────────────────────────────────────────────────────
// CLARIFICATIONS — vendor asks, buyer answers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /rfqs/:rfqId/clarifications
 * Vendor submits a clarification question on an open RFQ.
 * Only allowed when rfq.allowClarifications = true and status is OPEN/PUBLISHED.
 * Body: AskClarificationDto — questionText
 */
router.post(
  "/rfqs/:rfqId/clarifications",
  authenticate,
  requireVendor,
  clarificationController.askClarification,
);

/**
 * POST /rfqs/:rfqId/clarifications/:id/answer
 * Buyer answers a pending clarification.
 * Body: AnswerClarificationDto — answerText, isVisibleToAllVendors?
 * If isVisibleToAllVendors=true all invited vendor users are notified.
 */
router.post(
  "/rfqs/:rfqId/clarifications/:id/answer",
  authenticate,
  requireBuyer,
  clarificationController.answerClarification,
);

// ─────────────────────────────────────────────────────────────────────────────
// PRICE REVISIONS — buyer requests, vendor responds via quotation revision
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /rfqs/:rfqId/price-revisions
 * Buyer requests a revised price from a vendor during EVALUATION.
 * Body: RequestPriceRevisionDto — vendorId, reasonText?, respondBy?, internalNote?
 * Vendor receives a notification and submits a revised quotation to respond.
 */
router.post(
  "/rfqs/:rfqId/price-revisions",
  authenticate,
  requireBuyer,
  priceRevisionController.requestRevision,
);

// ─────────────────────────────────────────────────────────────────────────────
// BID RANKINGS — buyer records L1/L2/L3 evaluation outcome
// ─────────────────────────────────────────────────────────────────────────────

/**
 * PUT /rfqs/:rfqId/rankings
 * Save (upsert) bid rankings for an RFQ in EVALUATION status.
 * Body: SaveBidRankingsDto — rankings[] (vendorId, rankLabel, quotedAmount, …)
 * Permission: PROCUREMENT_STAFF or PROCUREMENT_ADMIN
 */
router.put(
  "/rfqs/:rfqId/rankings",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  bidRankingController.saveRankings,
);

/**
 * GET /rfqs/:rfqId/rankings
 * Fetch the saved rankings for an RFQ.
 * Buyer only.
 */
router.get(
  "/rfqs/:rfqId/rankings",
  authenticate,
  requireBuyer,
  bidRankingController.getRankings,
);

// ─────────────────────────────────────────────────────────────────────────────
// PURCHASE ORDERS — full lifecycle
// ─────────────────────────────────────────────────────────────────────────────

/**
 * POST /rfqs/:rfqId/purchase-orders
 * Generate a PO from the awarded quotation. RFQ must be in AWARDED status.
 * Automatically transitions the RFQ to CLOSED.
 * Body: GeneratePurchaseOrderDto — paymentTerms?, deliveryTerms?, internalNotes?,
 *       expectedDeliveryDate?
 * Permission: PROCUREMENT_STAFF or PROCUREMENT_ADMIN
 */
router.post(
  "/rfqs/:rfqId/purchase-orders",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  purchaseOrderController.generatePurchaseOrder,
);

/**
 * GET /purchase-orders/:id
 * Get a single PO by ID.
 * Vendors may only fetch their own. Buyers see all.
 */
router.get(
  "/purchase-orders/:id",
  authenticate,
  purchaseOrderController.getPurchaseOrder,
);

/**
 * POST /purchase-orders/:id/issue
 * Transition PO DRAFT → ISSUED. Notifies vendor to acknowledge.
 * Permission: PROCUREMENT_STAFF or PROCUREMENT_ADMIN
 */
router.post(
  "/purchase-orders/:id/issue",
  authenticate,
  requireBuyer,
  requirePermission("PROCUREMENT_STAFF", "PROCUREMENT_ADMIN"),
  purchaseOrderController.issuePurchaseOrder,
);

/**
 * POST /purchase-orders/:id/acknowledge
 * Vendor confirms receipt of an ISSUED PO. Transitions to ACKNOWLEDGED.
 * Body: AcknowledgePurchaseOrderDto — note?
 * Vendor only. Scoped to their own PO.
 */
router.post(
  "/purchase-orders/:id/acknowledge",
  authenticate,
  requireVendor,
  purchaseOrderController.acknowledgePurchaseOrder,
);

/**
 * POST /purchase-orders/:id/deliver
 * Buyer marks an ACKNOWLEDGED PO as DELIVERED (goods/services received).
 * Body: MarkDeliveredDto — note?
 */
router.post(
  "/purchase-orders/:id/deliver",
  authenticate,
  requireBuyer,
  purchaseOrderController.markDelivered,
);

/**
 * POST /purchase-orders/:id/documents
 * Attach a document to a PO (signed copy, challan, GRN, vendor invoice, etc.).
 * Both buyers and vendors may attach. Vendor access scoped to their own PO.
 * Body: AddPoDocumentDto — documentType, displayName, fileUrl, …
 */
router.post(
  "/purchase-orders/:id/documents",
  authenticate,
  purchaseOrderController.addDocument,
);

/**
 * GET /vendor/purchase-orders
 * List all POs issued to the authenticated vendor.
 */
router.get(
  "/vendor/purchase-orders",
  authenticate,
  requireVendor,
  purchaseOrderController.listMyPurchaseOrders,
);

// ─────────────────────────────────────────────────────────────────────────────
// VENDOR DASHBOARD — vendor-side aggregates
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /vendor/invitations
 * List RFQs the vendor has been invited to, with bid/timer status.
 * Query: page, limit, filter (all|open|quoted|pending|past), search
 */
router.get(
  "/vendor/invitations",
  authenticate,
  requireVendor,
  vendorDashboardController.listInvitations,
);

/**
 * GET /vendor/award-status
 * List RFQs where the authenticated vendor has been awarded the contract.
 */
router.get(
  "/vendor/award-status",
  authenticate,
  requireVendor,
  vendorDashboardController.getAwardStatus,
);

// ─────────────────────────────────────────────────────────────────────────────
// VENDOR DIRECTORY — buyer vendor lookup for RFQ creation
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /vendors
 * List active vendors for buyer RFQ invitation.
 * Query: page, limit, search, supplyCategory
 */
router.get(
  "/vendors",
  authenticate,
  requireBuyer,
  vendorDirectoryController.list,
);

// ─────────────────────────────────────────────────────────────────────────────
// AUDIT LOGS — buyer / admin read-only
// ─────────────────────────────────────────────────────────────────────────────

/**
 * GET /audit-logs
 * Platform-wide audit log.
 * Query: page, limit, rfqId?, vendorId?, action?, fromDate?, toDate?
 * Buyer only.
 */
router.get(
  "/audit-logs",
  authenticate,
  requireBuyer,
  auditLogController.list,
);

/**
 * GET /rfqs/:rfqId/audit-logs
 * Audit events scoped to a single RFQ.
 * Buyer only.
 */
router.get(
  "/rfqs/:rfqId/audit-logs",
  authenticate,
  requireBuyer,
  auditLogController.listForRfq,
);

export default router;