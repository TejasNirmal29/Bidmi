import { validate } from "@/lib/validator.mts";
import { SelectionModesQueryDto, VendorSearchQueryDto } from "./dto.mts";

export const validateVendorSearchQuery = validate(VendorSearchQueryDto, "query");
export const validateSelectionModesQuery = validate(
  SelectionModesQueryDto,
  "query",
);
