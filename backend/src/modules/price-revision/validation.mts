import { validate } from "@/lib/validator.mts";
import {
  RequestPriceRevisionDto,
  RfqIdParamDto,
  PriceRevisionParamDto,
} from "./dto.mts";

export const validateRequestPriceRevision = validate(RequestPriceRevisionDto);
export const validateRfqIdParam = validate(RfqIdParamDto, "params");
export const validatePriceRevisionParam = validate(
  PriceRevisionParamDto,
  "params",
);
