import { validate } from "@/lib/validator.mts";
import { AuditLogQueryDto, RfqIdParamDto } from "./dto.mts";

export const validateAuditLogQuery = validate(AuditLogQueryDto, "query");
export const validateRfqIdParam = validate(RfqIdParamDto, "params");
