import { validate } from "@/lib/validator.mts";
import {
  GeneratePurchaseOrderDto,
  UpdatePurchaseOrderDto,
  AcknowledgePurchaseOrderDto,
  MarkDeliveredDto,
  AddPoDocumentDto,
  UpdatePoDocumentDto,
  CreateLegacyPurchaseOrderDto,
  IssuePurchaseOrderDto,
  RejectPurchaseOrderDto,
  AmendPurchaseOrderDto,
  ListPurchaseOrdersQueryDto,
  ListVendorPurchaseOrdersQueryDto,
  PoBudgetPreviewQueryDto,
  RfqIdParamDto,
  IdParamDto,
  PoAndDocIdParamDto,
} from "./dto.mts";

export const validateGeneratePurchaseOrder = validate(GeneratePurchaseOrderDto);
export const validateUpdatePurchaseOrder = validate(UpdatePurchaseOrderDto);
export const validateAcknowledgePurchaseOrder = validate(
  AcknowledgePurchaseOrderDto,
);
export const validateMarkDelivered = validate(MarkDeliveredDto);
export const validateAddPoDocument = validate(AddPoDocumentDto);
export const validateUpdatePoDocument = validate(UpdatePoDocumentDto);
export const validateCreateLegacyPurchaseOrder = validate(
  CreateLegacyPurchaseOrderDto,
);
export const validateIssuePurchaseOrder = validate(IssuePurchaseOrderDto);
export const validateRejectPurchaseOrder = validate(RejectPurchaseOrderDto);
export const validateAmendPurchaseOrder = validate(AmendPurchaseOrderDto);
export const validateListPurchaseOrdersQuery = validate(
  ListPurchaseOrdersQueryDto,
  "query",
);
export const validateListVendorPurchaseOrdersQuery = validate(
  ListVendorPurchaseOrdersQueryDto,
  "query",
);
export const validatePoBudgetPreviewQuery = validate(
  PoBudgetPreviewQueryDto,
  "query",
);
export const validateRfqIdParam = validate(RfqIdParamDto, "params");
export const validateIdParam = validate(IdParamDto, "params");
export const validatePoAndDocIdParam = validate(PoAndDocIdParamDto, "params");
