import { validate } from "@/lib/validator.mts";
import { ReportQueryDto } from "./dto.mts";

export const validateReportQuery = validate(ReportQueryDto, "query");
