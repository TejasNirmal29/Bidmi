import { validate } from "@/lib/validator.mts";
import {
  SaveBidRankingsDto,
  UpdateVendorScoresDto,
  RejectVendorDto,
  DisqualifyVendorDto,
  OverrideRankDto,
  ApproveRankingsDto,
  PublishRankingsDto,
  VendorIdParamDto,
  RfqIdParamDto,
} from "./dto.mts";

export const validateSaveBidRankings = validate(SaveBidRankingsDto);
export const validateUpdateVendorScores = validate(UpdateVendorScoresDto);
export const validateRejectVendor = validate(RejectVendorDto);
export const validateDisqualifyVendor = validate(DisqualifyVendorDto);
export const validateOverrideRank = validate(OverrideRankDto);
export const validateApproveRankings = validate(ApproveRankingsDto);
export const validatePublishRankings = validate(PublishRankingsDto);
export const validateRfqIdParam = validate(RfqIdParamDto, "params");
export const validateVendorIdParam = validate(VendorIdParamDto, "params");
