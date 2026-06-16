import { validate } from "@/lib/validator.mts";
import {
  GeneratePurchaseOrderDto,
  AcknowledgePurchaseOrderDto,
  MarkDeliveredDto,
  AddPoDocumentDto,
  RfqIdParamDto,
  IdParamDto,
} from "./dto.mts";

export const validateGeneratePurchaseOrder = validate(GeneratePurchaseOrderDto);
export const validateAcknowledgePurchaseOrder = validate(
  AcknowledgePurchaseOrderDto,
);
export const validateMarkDelivered = validate(MarkDeliveredDto);
export const validateAddPoDocument = validate(AddPoDocumentDto);
export const validateRfqIdParam = validate(RfqIdParamDto, "params");
export const validateIdParam = validate(IdParamDto, "params");
