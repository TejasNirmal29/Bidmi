import dayjs from "dayjs";
import { validateLeaderboardVisibility } from "@utils/rfq/leaderboard";

export function validateLineItem(item) {
  const errors = [];
  const name = item.name?.trim() ?? "";

  if (!name) errors.push("Line item name is required");
  else if (name.length < 2) errors.push("Line item name must be at least 2 characters");

  const qty = Number(item.quantity);
  if (!qty || qty <= 0) errors.push("Quantity must be greater than 0");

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
  if (!form.submissionDeadline) errors.push("Submission deadline is required");

  const budget = Number(form.budgetAmount);
  if (form.budgetAmount == null || form.budgetAmount === "" || Number.isNaN(budget) || budget < 0) {
    errors.push("RFQ budget is required");
  }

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
