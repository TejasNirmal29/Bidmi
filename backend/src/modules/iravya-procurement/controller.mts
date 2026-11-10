import type { Request, Response } from "express";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import { IravyaOfferTier } from "@prisma/client.ts";
import HttpResponse from "@/utils/response.mts";
import { iravyaProcurementService } from "./service.mts";
import type { CreateRequestDtoType, UpdateRequestDtoType, PlatformRequestListQueryDtoType } from "./validation.mts";
import type { PlatformIravyaVendorListQueryDtoType } from "@/modules/vendor/dto.mts";
function actor(req: Request) {
  const user = (req as AuthRequest).user;
  if (!user) throw new AppError("Unauthorized", 401);
  return user;
}

export const iravyaProcurementController = {
  config: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.getConfig(actor(req).organizationId!), "Procurement subscription"),
  platformList: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.listPlatformRequests((req.parsedQuery ?? req.query) as PlatformRequestListQueryDtoType), "Platform procurement requests"),
  platformFulfillmentVendors: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.listPlatformSourcingVendors((req.parsedQuery ?? req.query) as PlatformIravyaVendorListQueryDtoType), "Eligible fulfillment vendors"),
  platformGet: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.getPlatformRequest(req.params.id as string), "Platform procurement request"),
  platformDownloadRequestAttachment: async (req: Request, res: Response) => {
    const file = await iravyaProcurementService.getPlatformRequestAttachmentPath(req.params.id as string, req.params.attachmentId as string);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.displayName)}`);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.sendFile(file.filePath);
  },
  platformSaveOffers: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.savePlatformOffers(req.params.id as string, req.body, actor(req)), "Offers saved"),
  platformUploadOfferAttachment: async (req: Request, res: Response) => {
    if (!req.file) throw new AppError("Choose a file to upload", 400);
    const attachment = await iravyaProcurementService.savePlatformOfferAttachment(req.params.id as string, req.query.tier as IravyaOfferTier, req.file);
    HttpResponse.created(res, { id: attachment.id, displayName: attachment.displayName, mimeType: attachment.mimeType, fileSizeBytes: attachment.fileSizeBytes, publishedAt: attachment.publishedAt }, "Customer file uploaded");
  },
  platformDownloadOfferAttachment: async (req: Request, res: Response) => {
    const file = await iravyaProcurementService.getPlatformOfferAttachmentPath(req.params.id as string, req.params.attachmentId as string);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.displayName)}`);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.sendFile(file.filePath);
  },
  platformMessages: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.listPlatformMessages(req.params.id as string), "Request messages"),
  platformSendMessage: async (req: Request, res: Response) => HttpResponse.created(res, await iravyaProcurementService.sendPlatformMessage(req.params.id as string, req.body.message, "Iravya Procurement", actor(req)), "Message sent to company"),
  platformUpdateStatus: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.updatePlatformStatus(req.params.id as string, req.body.status, actor(req)), "Request status updated"),
  subscriptionSummary: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.getSubscriptionSummary(actor(req).organizationId!), "Procurement subscription summary"),
  catalog: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.getCatalog(actor(req).organizationId!, typeof req.query.industry === "string" ? req.query.industry : undefined, typeof req.query.category === "string" ? req.query.category : undefined), "Catalog loaded"),
  list: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.list(actor(req).organizationId!, (req.parsedQuery as { status?: string } | undefined)?.status as never), "Service requests"),
  get: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.get(req.params.id as string, actor(req).organizationId!), "Service request"),
  create: async (req: Request, res: Response) => HttpResponse.created(res, await iravyaProcurementService.create(req.body as CreateRequestDtoType, actor(req)), "Service request created"),
  update: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.update(req.params.id as string, req.body as UpdateRequestDtoType, actor(req)), "Service request updated"),
  submit: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.submit(req.params.id as string, actor(req)), "Sent for approval"),
  review: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.review(req.params.id as string, req.body.decision, req.body.note, actor(req)), "Review saved"),
  selectOffer: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.selectOffer(req.params.id as string, req.body.tier, actor(req)), "Offer selected"),
  vendorQuotes: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.listVendorSourcing(actor(req).vendorId!), "Procurement invitations loaded"),
  vendorDownloadQuoteAttachment: async (req: Request, res: Response) => {
    const file = await iravyaProcurementService.getVendorQuoteAttachmentPath(req.params.id as string, req.params.revisionId as string, Number(req.params.attachmentIndex), actor(req).vendorId!);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.displayName)}`);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.sendFile(file.filePath);
  },
  platformDownloadVendorQuoteAttachment: async (req: Request, res: Response) => {
    const file = await iravyaProcurementService.getVendorQuoteAttachmentPath(req.params.id as string, req.params.revisionId as string, Number(req.params.attachmentIndex));
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.displayName)}`);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.sendFile(file.filePath);
  },
  submitVendorQuote: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.submitVendorSourcingQuote(req.params.id as string, actor(req), req.body), "Quotation saved"),
  declineVendorQuote: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.declineVendorSourcing(req.params.id as string, actor(req), req.body.reason), "Invitation declined"),
  buyerMessages: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.listMessages(req.params.id as string, actor(req).organizationId!), "Request messages"),
  sendBuyerMessage: async (req: Request, res: Response) => HttpResponse.created(res, await iravyaProcurementService.sendMessage(req.params.id as string, req.body.message, "BUYER", actor(req).name, actor(req).organizationId!), "Clarification sent to procurement"),
  downloadOfferAttachment: async (req: Request, res: Response) => {
    const file = await iravyaProcurementService.getBuyerOfferAttachment(req.params.id as string, req.params.tier as IravyaOfferTier, req.params.attachmentId as string, actor(req).organizationId!);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.displayName)}`);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.sendFile(file.filePath);
  },
};
