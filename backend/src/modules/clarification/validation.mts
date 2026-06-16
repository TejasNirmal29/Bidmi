import { validate } from "@/lib/validator.mts";
import {
  AskClarificationDto,
  AnswerClarificationDto,
  RfqIdParamDto,
  RfqAndIdParamDto,
} from "./dto.mts";

export const validateAskClarification = validate(AskClarificationDto);
export const validateAnswerClarification = validate(AnswerClarificationDto);
export const validateRfqIdParam = validate(RfqIdParamDto, "params");
export const validateRfqAndIdParam = validate(RfqAndIdParamDto, "params");
