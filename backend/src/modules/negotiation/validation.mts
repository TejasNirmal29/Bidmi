import { validate } from "@/lib/validator.mts";
import {
  OpenNegotiationDto,
  SendNegotiationMessageDto,
  CloseNegotiationDto,
  ListNegotiationsQueryDto,
  RfqIdParamDto,
  RfqAndIdParamDto,
} from "./dto.mts";

export const validateOpenNegotiation = validate(OpenNegotiationDto);
export const validateSendNegotiationMessage = validate(SendNegotiationMessageDto);
export const validateCloseNegotiation = validate(CloseNegotiationDto);
export const validateListNegotiationsQuery = validate(
  ListNegotiationsQueryDto,
  "query",
);
export const validateRfqIdParam = validate(RfqIdParamDto, "params");
export const validateRfqAndIdParam = validate(RfqAndIdParamDto, "params");
