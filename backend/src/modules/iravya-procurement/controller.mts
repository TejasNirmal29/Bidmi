import type { Request, Response } from "express";
import { AppError } from "@/middlewares/error.middleware.mts";
import type { AuthRequest } from "@/middlewares/authMiddleware.mts";
import { IravyaOfferTier } from "@prisma/client.ts";
import HttpResponse from "@/utils/response.mts";
import { iravyaProcurementService, verifyRiplSignature } from "./service.mts";
import type { CreateRequestDtoType, ReceiveOffersDtoType, UpdateRequestDtoType } from "./validation.mts";

function actor(req: Request) {
  const user = (req as AuthRequest).user;
  if (!user) throw new AppError("Unauthorized", 401);
  return user;
}

export const iravyaProcurementController = {
  config: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.getConfig(actor(req).organizationId!), "Procurement subscription"),
  subscriptionSummary: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.getSubscriptionSummary(actor(req).organizationId!), "Procurement subscription summary"),
  syncOutbox: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.listSubscriptionSyncOutbox(actor(req).organizationId!), "Subscription sync issues"),
  retrySyncOutbox: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.retrySubscriptionSyncOutbox(req.params.id as string, actor(req).organizationId!, actor(req).sub), "Subscription sync batch requeued"),
  catalog: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.getCatalog(actor(req).organizationId!, typeof req.query.industry === "string" ? req.query.industry : undefined, typeof req.query.category === "string" ? req.query.category : undefined), "Catalog loaded"),
  list: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.list(actor(req).organizationId!, typeof req.query.status === "string" ? req.query.status as never : undefined), "Service requests"),
  get: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.get(req.params.id as string, actor(req).organizationId!), "Service request"),
  create: async (req: Request, res: Response) => HttpResponse.created(res, await iravyaProcurementService.create(req.body as CreateRequestDtoType, actor(req)), "Service request created"),
  update: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.update(req.params.id as string, req.body as UpdateRequestDtoType, actor(req)), "Service request updated"),
  submit: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.submit(req.params.id as string, actor(req)), "Sent for approval"),
  review: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.review(req.params.id as string, req.body.decision, req.body.note, actor(req)), "Review saved"),
  retry: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.retryDelivery(req.params.id as string, actor(req)), "Delivery retried"),
  selectOffer: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.selectOffer(req.params.id as string, req.body.tier, actor(req)), "Offer selected"),
  receiveOffers: async (req: Request, res: Response) => {
    if (!verifyRiplSignature(req)) throw new AppError("Unauthorized RIPL callback", 401);
    const row = await iravyaProcurementService.receiveOffers(req.params.id as string, req.body as ReceiveOffersDtoType, req);
    HttpResponse.ok(res, row, "Offers received");
  },
  receiveStatus: async (req: Request, res: Response) => {
    if (!verifyRiplSignature(req)) throw new AppError("Unauthorized RIPL callback", 401);
    const row = await iravyaProcurementService.updateStatusFromRipl(req.params.id as string, req.body.status, req);
    HttpResponse.ok(res, row, "RIPL status updated");
  },
  downloadAttachment: async (req: Request, res: Response) => {
    const filePath = await iravyaProcurementService.getAttachmentPath(req.params.id as string, req.params.attachmentId as string);
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Disposition", "attachment");
    res.sendFile(filePath);
  },
  uploadOfferAttachment: async (req: Request, res: Response) => {
    if (!req.file) throw new AppError("Choose a file to upload", 400);
    const attachment = await iravyaProcurementService.saveRiplOfferAttachment(
      req.params.id as string,
      req.query.tier as IravyaOfferTier,
      req.file,
      req,
    );
    HttpResponse.created(res, { id: attachment.id, displayName: attachment.displayName, mimeType: attachment.mimeType, fileSizeBytes: attachment.fileSizeBytes }, "Offer attachment uploaded");
  },
  buyerMessages: async (req: Request, res: Response) => HttpResponse.ok(res, await iravyaProcurementService.listMessages(req.params.id as string, actor(req).organizationId!), "Request messages"),
  riplMessages: async (req: Request, res: Response) => {
    if (!verifyRiplSignature(req)) throw new AppError("Unauthorized RIPL message request", 401);
    HttpResponse.ok(res, await iravyaProcurementService.listMessages(req.params.id as string), "Request messages");
  },
  sendBuyerMessage: async (req: Request, res: Response) => HttpResponse.created(res, await iravyaProcurementService.sendMessage(req.params.id as string, req.body.message, "BUYER", actor(req).name, actor(req).organizationId!), "Clarification sent to RIPL"),
  sendRiplMessage: async (req: Request, res: Response) => {
    if (!verifyRiplSignature(req)) throw new AppError("Unauthorized RIPL message", 401);
    HttpResponse.created(res, await iravyaProcurementService.sendMessage(req.params.id as string, req.body.message, "RIPL", "RIPL Procurement", undefined, req), "Clarification sent to buyer");
  },
  downloadOfferAttachment: async (req: Request, res: Response) => {
    const file = await iravyaProcurementService.getBuyerOfferAttachment(req.params.id as string, req.params.tier as IravyaOfferTier, req.params.attachmentId as string, actor(req).organizationId!);
    res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(file.displayName)}`);
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader("Cache-Control", "private, no-store");
    res.sendFile(file.filePath);
  },
};
