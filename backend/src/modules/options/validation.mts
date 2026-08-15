import { validate } from "@/lib/validator.mts";
import {
  SelectionModesQueryDto,
  VendorSearchQueryDto,
  UpdateRfqListsDto,
  UpdatePoBrandingDto,
} from "./dto.mts";

export const validateVendorSearchQuery = validate(VendorSearchQueryDto, "query");
export const validateSelectionModesQuery = validate(
  SelectionModesQueryDto,
  "query",
);
export const validateUpdateRfqLists = validate(UpdateRfqListsDto);
export const validateUpdatePoBranding = validate(UpdatePoBrandingDto);
