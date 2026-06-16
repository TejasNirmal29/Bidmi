import { validate } from "@/lib/validator.mts";
import { RequestPriceRevisionDto, RfqIdParamDto } from "./dto.mts";

export const validateRequestPriceRevision = validate(RequestPriceRevisionDto);
export const validateRfqIdParam = validate(RfqIdParamDto, "params");
