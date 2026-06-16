import { validate } from "@/lib/validator.mts";
import {
  SubmitQuotationDto,
  WithdrawQuotationDto,
  AddQuotationDocumentDto,
  ReplaceQuotationDocumentDto,
  VendorQuotationsQueryDto,
  RfqIdParamDto,
  RfqAndDocIdParamDto,
  IdParamDto,
} from "./dto.mts";

export const validateSubmitQuotation = validate(SubmitQuotationDto);
export const validateWithdrawQuotation = validate(WithdrawQuotationDto);
export const validateAddQuotationDocument = validate(AddQuotationDocumentDto);
export const validateReplaceQuotationDocument = validate(
  ReplaceQuotationDocumentDto,
);
export const validateVendorQuotationsQuery = validate(
  VendorQuotationsQueryDto,
  "query",
);
export const validateRfqIdParam = validate(RfqIdParamDto, "params");
export const validateRfqAndDocIdParam = validate(RfqAndDocIdParamDto, "params");
export const validateIdParam = validate(IdParamDto, "params");
