import { validate } from "@/lib/validator.mts";
import {
  AddVendorDocumentDto,
  VendorDocumentParamDto,
  VendorIdParamDto,
} from "./dto.mts";

export const validateVendorIdParam = validate(VendorIdParamDto, "params");
export const validateVendorDocumentParam = validate(
  VendorDocumentParamDto,
  "params",
);
export const validateAddVendorDocument = validate(AddVendorDocumentDto);
