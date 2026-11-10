import dayjs from "dayjs";
import { validateLeaderboardVisibility } from "@utils/rfq/leaderboard";

export function validateLineItem(item) {
  const errors = [];
  const name = item.name?.trim() ?? "";

  if (!name) errors.push("Line item name is required");
  else if (name.length < 2) errors.push("Line item name must be at least 2 characters");
  else if (name.length > 200) errors.push("Line item name cannot exceed 200 characters");

  const qty = Number(item.quantity);
  if (!Number.isFinite(qty) || qty <= 0) errors.push("Quantity must be greater than 0");
  if (!item.uom || item.uom.length > 30) errors.push("Select a unit of measure (up to 30 characters)");
  if ((item.lineCode?.trim().length ?? 0) > 20) errors.push("Item code cannot exceed 20 characters");
  if ((item.description?.trim().length ?? 0) > 500) errors.push("Item description cannot exceed 500 characters");

  return errors;
}

import {
  RfqType,
  VendorSelectionMode,
  getModesForRfqType,
} from "@constants/rfq";

export function validateCreateRfqForm(form, lineItems, invitedVendorIds) {
  const errors = [];

  const title = form.title?.trim() ?? "";
  if (title.length < 5) errors.push("RFQ title must be at least 5 characters");
  if (title.length > 300) errors.push("RFQ title cannot exceed 300 characters");
  if ((form.description?.trim().length ?? 0) > 2000) errors.push("Description cannot exceed 2,000 characters");
  if ((form.projectReference?.trim().length ?? 0) > 200) errors.push("Project reference cannot exceed 200 characters");
  if ((form.deliveryLocation?.trim().length ?? 0) > 200) errors.push("Delivery location cannot exceed 200 characters");
  if ((form.termsAndConditions?.length ?? 0) > 20000) errors.push("Terms and conditions cannot exceed 20,000 characters");
  if (!form.submissionDeadline) errors.push("Submission deadline is required");

  const budget = Number(form.budgetAmount);
  if (form.budgetAmount == null || form.budgetAmount === "" || Number.isNaN(budget) || budget < 0) {
    errors.push("RFQ budget is required");
  }
  if (!Number.isFinite(budget) || budget > 1_000_000_000_000) errors.push("RFQ budget must not exceed 1,000,000,000,000");
  if (!form.requestingDept) errors.push("Department is required");
  if (!form.category) errors.push("Category is required");
  if (!/^[A-Za-z]{3}$/.test(String(form.currency ?? ""))) errors.push("Select a valid 3-letter currency");

  if (form.submissionDeadline && dayjs(form.submissionDeadline).isBefore(dayjs())) {
    errors.push("Submission deadline must be in the future");
  }

  if (
    form.submissionDeadline &&
    form.expectedDelivery &&
    dayjs(form.expectedDelivery)
      .startOf("day")
      .isBefore(dayjs(form.submissionDeadline).startOf("day"))
  ) {
    errors.push("Expected delivery must be on or after the submission deadline date");
  }

  const rfqType = String(form.rfqType ?? RfqType.PRIVATE).toUpperCase();
  const mode = String(form.vendorSelectionMode ?? VendorSelectionMode.SPECIFIC).toUpperCase();
  const allowedModes = getModesForRfqType(rfqType).map((m) => m.value);

  if (!allowedModes.includes(mode)) {
    errors.push("Invalid vendor selection mode for the chosen RFQ type");
  }

  const requiresVendors = getModesForRfqType(rfqType).find(
    (m) => m.value === mode,
  )?.requiresVendorList;

  if (requiresVendors && !invitedVendorIds.length) {
    errors.push("Select at least one vendor for this RFQ type");
  }

  if (
    rfqType === RfqType.PUBLIC &&
    mode === VendorSelectionMode.OPEN &&
    invitedVendorIds.length > 0
  ) {
    errors.push("Open public RFQs do not use an invite list");
  }

  const namedItems = lineItems.filter((item) => item.name?.trim());
  if (!namedItems.length) errors.push("Add at least one line item");

  namedItems.forEach((item, index) => {
    validateLineItem(item).forEach((msg) =>
      errors.push(`Item ${index + 1}: ${msg}`),
    );
  });

  if (form.allowNegotiations !== false) {
    const threads = Number(form.negotiationMaxThreads ?? 1);
    if (!threads || threads < 1 || threads > 10) {
      errors.push("Max negotiation threads per vendor must be between 1 and 10");
    }
  }

  errors.push(...validateLeaderboardVisibility(form));

  return errors;
}
