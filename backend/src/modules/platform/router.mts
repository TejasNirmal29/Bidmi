import { Router } from "express";
import platformBillingRouter from "@/modules/billing/platform/platform-billing.routes.mts";
import multer from "multer";
import platformController from "./controller.mts";
import {
  authenticate,
  requirePlatform,
} from "@/middlewares/authMiddleware.mts";
import { validate } from "@/lib/validator.mts";
import {
  CreateOrganizationDto,
  UpdateOrganizationDto,
  UpdateOrganizationEntitlementPolicyDto,
  IdParamDto,
  CreatePlanDto,
  UpdatePlanDto,
  DuplicatePlanDto,
  PlanCodeParamDto,
  AssignPlanDto,
  CreatePlatformOperatorDto,
  UpdatePlatformOperatorDto,
  PlatformAuditQueryDto,
  SoftDeleteOrganizationDto,
  ListOrganizationsQueryDto,
} from "./dto.mts";
import { ConfigureSubscriptionDto } from "@/modules/iravya-procurement/validation.mts";
import { IdParamDto as ProcurementIdParamDto, OfferAttachmentParamDto, VendorQuoteAttachmentParamDto, PlatformSaveOffersDto, ProcurementMessageDto, OfferAttachmentQueryDto, PlatformRequestStatusDto, PlatformRequestListQueryDto, PlatformCatalogIdParamDto, PlatformCategoryIdParamDto, PlatformItemIdParamDto, PlatformCatalogItemsQueryDto, PlatformCatalogListQueryDto, PlatformCatalogStatusDto, PlatformCreateIndustryCatalogDto, PlatformCreateProcurementCategoryDto, PlatformCreateProcurementItemDto, PlatformSourcingParamsDto } from "@/modules/iravya-procurement/validation.mts";
import { iravyaProcurementController } from "@/modules/iravya-procurement/controller.mts";
import { CreateVendorDto, PlatformCreateVendorDto, PlatformIravyaVendorIdDto, PlatformIravyaVendorListQueryDto, PlatformIravyaVendorStatusDto } from "@/modules/vendor/dto.mts";
import { vendorDirectoryController } from "@/modules/vendor/controller.mts";
import { AnnualPlanRequestIdParams, CancelAnnualPlanRequestDto, FulfillAnnualPlanRequestDto } from "@/modules/billing/services/annual-plan-request.service.mts";

const router = Router();
const procurementOfferUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } }).single("file");

router.use(authenticate, requirePlatform);
router.use("/billing", platformBillingRouter);

router.get("/iravya-procurement/requests", validate(PlatformRequestListQueryDto, "query"), iravyaProcurementController.platformList);
router.get("/iravya-procurement/fulfillment-vendors", validate(PlatformIravyaVendorListQueryDto, "query"), iravyaProcurementController.platformFulfillmentVendors);
router.get("/iravya-procurement/vendors", validate(PlatformIravyaVendorListQueryDto, "query"), vendorDirectoryController.listPlatformIravyaVendors);
router.post("/iravya-procurement/vendors", validate(PlatformCreateVendorDto), vendorDirectoryController.createPlatformIravyaVendor);
router.get("/iravya-procurement/vendors/:vendorId", validate(PlatformIravyaVendorIdDto, "params"), vendorDirectoryController.getPlatformIravyaVendor);
router.put("/iravya-procurement/vendors/:vendorId", validate(PlatformIravyaVendorIdDto, "params"), validate(PlatformCreateVendorDto), vendorDirectoryController.updatePlatformIravyaVendor);
router.patch("/iravya-procurement/vendors/:vendorId/status", validate(PlatformIravyaVendorIdDto, "params"), validate(PlatformIravyaVendorStatusDto), vendorDirectoryController.setPlatformIravyaVendorStatus);

router.get("/iravya-procurement/catalogs", validate(PlatformCatalogListQueryDto, "query"), platformController.listProcurementCatalogs);
router.post("/iravya-procurement/catalogs", validate(PlatformCreateIndustryCatalogDto), platformController.createProcurementCatalog);
router.get("/iravya-procurement/catalogs/:catalogId", validate(PlatformCatalogIdParamDto, "params"), platformController.getProcurementCatalog);
router.patch("/iravya-procurement/catalogs/:catalogId", validate(PlatformCatalogIdParamDto, "params"), validate(PlatformCatalogStatusDto), platformController.updateProcurementCatalogStatus);
router.post("/iravya-procurement/catalogs/:catalogId/categories", validate(PlatformCatalogIdParamDto, "params"), validate(PlatformCreateProcurementCategoryDto), platformController.createProcurementCategory);
router.get("/iravya-procurement/catalog-categories/:categoryId", validate(PlatformCategoryIdParamDto, "params"), validate(PlatformCatalogItemsQueryDto, "query"), platformController.getProcurementCategory);
router.post("/iravya-procurement/catalog-categories/:categoryId/items", validate(PlatformCategoryIdParamDto, "params"), validate(PlatformCreateProcurementItemDto), platformController.createProcurementItem);
router.patch("/iravya-procurement/catalog-categories/:categoryId", validate(PlatformCategoryIdParamDto, "params"), validate(PlatformCatalogStatusDto), platformController.updateProcurementCategoryStatus);
router.patch("/iravya-procurement/catalog-items/:itemId", validate(PlatformItemIdParamDto, "params"), validate(PlatformCatalogStatusDto), platformController.updateProcurementItemStatus);

router.get("/iravya-procurement/requests/:id", validate(ProcurementIdParamDto, "params"), iravyaProcurementController.platformGet);
router.get("/iravya-procurement/quotes/:id/revisions/:revisionId/attachments/:attachmentIndex", validate(VendorQuoteAttachmentParamDto, "params"), iravyaProcurementController.platformDownloadVendorQuoteAttachment);
router.post("/iravya-procurement/requests/:id/items/:itemId/vendors", validate(PlatformSourcingParamsDto, "params"), validate(CreateVendorDto), vendorDirectoryController.createPlatformProcurementVendor);
router.get("/iravya-procurement/requests/:id/attachments/:attachmentId", validate(OfferAttachmentParamDto, "params"), iravyaProcurementController.platformDownloadRequestAttachment);
router.put("/iravya-procurement/requests/:id/offers", validate(ProcurementIdParamDto, "params"), validate(PlatformSaveOffersDto), iravyaProcurementController.platformSaveOffers);
router.post("/iravya-procurement/requests/:id/offer-attachments", validate(ProcurementIdParamDto, "params"), validate(OfferAttachmentQueryDto, "query"), procurementOfferUpload, iravyaProcurementController.platformUploadOfferAttachment);
router.get("/iravya-procurement/requests/:id/offer-attachments/:attachmentId", validate(OfferAttachmentParamDto, "params"), iravyaProcurementController.platformDownloadOfferAttachment);
router.get("/iravya-procurement/requests/:id/messages", validate(ProcurementIdParamDto, "params"), iravyaProcurementController.platformMessages);
router.post("/iravya-procurement/requests/:id/messages", validate(ProcurementIdParamDto, "params"), validate(ProcurementMessageDto), iravyaProcurementController.platformSendMessage);
router.patch("/iravya-procurement/requests/:id/status", validate(ProcurementIdParamDto, "params"), validate(PlatformRequestStatusDto), iravyaProcurementController.platformUpdateStatus);

router.get("/dashboard", platformController.getDashboard);

router.get("/plans", platformController.listPlans);
router.post("/plans", validate(CreatePlanDto), platformController.createPlan);
router.post(
  "/plans/:code/duplicate",
  validate(PlanCodeParamDto, "params"),
  validate(DuplicatePlanDto),
  platformController.duplicatePlan,
);
router.patch(
  "/plans/:code",
  validate(PlanCodeParamDto, "params"),
  validate(UpdatePlanDto),
  platformController.updatePlan,
);

router.get(
  "/organizations",
  validate(ListOrganizationsQueryDto, "query"),
  platformController.listOrganizations,
);
router.get(
  "/organizations/:id",
  validate(IdParamDto, "params"),
  platformController.getOrganization,
);
router.post(
  "/organizations",
  validate(CreateOrganizationDto),
  platformController.createOrganization,
);
router.patch(
  "/organizations/:id",
  validate(IdParamDto, "params"),
  validate(UpdateOrganizationDto),
  platformController.updateOrganization,
);
router.patch(
  "/organizations/:id/entitlement-policy",
  validate(IdParamDto, "params"),
  validate(UpdateOrganizationEntitlementPolicyDto),
  platformController.updateOrganizationEntitlementPolicy,
);
router.post(
  "/organizations/:id/suspend",
  validate(IdParamDto, "params"),
  platformController.suspendOrganization,
);
router.post(
  "/organizations/:id/activate",
  validate(IdParamDto, "params"),
  platformController.activateOrganization,
);
router.post(
  "/organizations/:id/soft-delete",
  validate(IdParamDto, "params"),
  validate(SoftDeleteOrganizationDto),
  platformController.softDeleteOrganization,
);
router.post(
  "/organizations/:id/restore",
  validate(IdParamDto, "params"),
  platformController.restoreOrganization,
);
router.post(
  "/organizations/:id/assign-plan",
  validate(IdParamDto, "params"),
  validate(AssignPlanDto),
  platformController.assignPlan,
);
router.get(
  "/organizations/:id/iravya-procurement",
  validate(IdParamDto, "params"),
  platformController.getIravyaSubscription,
);
router.put(
  "/organizations/:id/iravya-procurement",
  validate(IdParamDto, "params"),
  validate(ConfigureSubscriptionDto),
  platformController.configureIravyaSubscription,
);

router.get("/operators", platformController.listOperators);
router.post(
  "/operators",
  validate(CreatePlatformOperatorDto),
  platformController.createOperator,
);
router.patch(
  "/operators/:id",
  validate(IdParamDto, "params"),
  validate(UpdatePlatformOperatorDto),
  platformController.updateOperator,
);
router.patch(
  "/operators/:id/toggle",
  validate(IdParamDto, "params"),
  platformController.toggleOperator,
);

router.get(
  "/audit",
  validate(PlatformAuditQueryDto, "query"),
  platformController.listAuditLogs,
);
router.get(
  "/audit/:id",
  validate(IdParamDto, "params"),
  platformController.getAuditLog,
);

router.get("/annual-plan-requests", platformController.listAnnualPlanRequests);
router.post(
  "/annual-plan-requests/:id/fulfill",
  validate(AnnualPlanRequestIdParams, "params"),
  validate(FulfillAnnualPlanRequestDto),
  platformController.fulfillAnnualPlanRequest,
);
router.post(
  "/annual-plan-requests/:id/cancel",
  validate(AnnualPlanRequestIdParams, "params"),
  validate(CancelAnnualPlanRequestDto),
  platformController.cancelAnnualPlanRequest,
);

export default router;
