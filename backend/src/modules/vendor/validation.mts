import { validate } from "@/lib/validator.mts";
import {
  VendorInvitationsQueryDto,
  VendorListQueryDto,
  CreateVendorDto,
  UpdateVendorProfileDto,
} from "./dto.mts";

export const validateVendorInvitationsQuery = validate(
  VendorInvitationsQueryDto,
  "query",
);
export const validateVendorListQuery = validate(VendorListQueryDto, "query");
export const validateCreateVendor = validate(CreateVendorDto);
export const validateUpdateVendorProfile = validate(UpdateVendorProfileDto);
