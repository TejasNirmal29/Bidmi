import type { JWTPayload } from "@/modules/auth/interface.mts";
import { assertBuyer } from "@/modules/shared/lib/guards.mts";
import { vendorRepository } from "@/modules/shared/repositories/vendor.repository.mts";
import {
  BUYER_DOCUMENT_TYPES,
  BUYER_DOCUMENT_REQUIRED_DEFAULTS,
  CURRENCIES,
  DEPARTMENTS,
  getModesForRfqType,
  PAYMENT_TERMS,
  PRICE_REVISION_REASONS,
  RFQ_CATEGORIES,
  TIMER_UNITS,
  UOM_OPTIONS,
  VENDOR_DOCUMENT_REQUIRED_DEFAULTS,
  VENDOR_DOCUMENT_TYPES,
} from "@/constants/rfq-options.mts";
import type {
  SelectionModesQueryDtoType,
  VendorSearchQueryDtoType,
} from "./dto.mts";

class OptionsService {
  getVendorSelectionModes(params: SelectionModesQueryDtoType) {
    return getModesForRfqType(params.rfqType);
  }

  async searchVendors(params: VendorSearchQueryDtoType, actor: JWTPayload) {
    assertBuyer(actor);
    const rows = await vendorRepository.findPickerList(params);
    return rows.map((vendor) => ({
      id: vendor.id,
      name: vendor.tradingName,
      code: vendor.vendorCode,
      category: vendor.supplyCategory,
    }));
  }

  getRfqFormOptions(_actor: JWTPayload) {
    assertBuyer(_actor);
    return {
      departments: DEPARTMENTS.map((value) => ({ value, label: value })),
      categories: RFQ_CATEGORIES.map((value) => ({ value, label: value })),
      currencies: CURRENCIES.map((value) => ({ value, label: value })),
      uomOptions: UOM_OPTIONS.map((value) => ({ value, label: value })),
      timerUnits: TIMER_UNITS,
      paymentTerms: PAYMENT_TERMS.map((value) => ({ value, label: value })),
      priceRevisionReasons: PRICE_REVISION_REASONS.map((value) => ({
        value,
        label: value,
      })),
      buyerDocumentTypes: BUYER_DOCUMENT_TYPES.map((value) => ({
        value,
        label: value,
      })),
      vendorDocumentTypes: VENDOR_DOCUMENT_TYPES.map((value) => ({
        value,
        label: value,
      })),
      defaultBuyerRequired: [...BUYER_DOCUMENT_REQUIRED_DEFAULTS],
      defaultVendorRequired: [...VENDOR_DOCUMENT_REQUIRED_DEFAULTS],
      buyerRoles: [
        { value: "PROCUREMENT_ADMIN", label: "Admin" },
        { value: "PROCUREMENT_STAFF", label: "Procurement Officer" },
        { value: "VIEWER", label: "Viewer" },
      ],
    };
  }
}

export const optionsService = new OptionsService();
