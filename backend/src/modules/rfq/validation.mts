import { validate } from "@/lib/validator.mts";
import {
  CreateRfqDto,
  UpdateRfqDto,
  RfqListQueryDto,
  ReopenBiddingDto,
  ReopenRfqDto,
  AwardRfqDto,
  CancelRfqDto,
  InviteVendorDto,
  AddRfqAttachmentDto,
  UpsertRfqLineItemsDto,
  IdParamDto,
  RfqAndIdParamDto,
} from "./dto.mts";

export const validateCreateRfq = validate(CreateRfqDto);
export const validateUpdateRfq = validate(UpdateRfqDto);
export const validateRfqListQuery = validate(RfqListQueryDto, "query");
export const validateReopenBidding = validate(ReopenBiddingDto);
export const validateReopenRfq = validate(ReopenRfqDto);
export const validateAwardRfq = validate(AwardRfqDto);
export const validateCancelRfq = validate(CancelRfqDto);
export const validateInviteVendor = validate(InviteVendorDto);
export const validateAddRfqAttachment = validate(AddRfqAttachmentDto);
export const validateUpsertLineItems = validate(UpsertRfqLineItemsDto);
export const validateIdParam = validate(IdParamDto, "params");
export const validateRfqAndIdParam = validate(RfqAndIdParamDto, "params");
