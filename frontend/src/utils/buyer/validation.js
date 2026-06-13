import dayjs from "dayjs";

export function validateLineItem(item) {
  const errors = [];
  const name = item.name?.trim() ?? "";

  if (!name) errors.push("Line item name is required");
  else if (name.length < 2) errors.push("Line item name must be at least 2 characters");

  const qty = Number(item.quantity);
  if (!qty || qty <= 0) errors.push("Quantity must be greater than 0");

  return errors;
}

export function validateCreateRfqForm(form, lineItems, invitedVendorIds) {
  const errors = [];

  const title = form.title?.trim() ?? "";
  if (title.length < 5) errors.push("RFQ title must be at least 5 characters");
  if (!form.submissionDeadline) errors.push("Submission deadline is required");

  if (form.submissionDeadline && dayjs(form.submissionDeadline).isBefore(dayjs())) {
    errors.push("Submission deadline must be in the future");
  }

  if (
    form.submissionDeadline &&
    form.expectedDelivery &&
    !dayjs(form.expectedDelivery).isAfter(dayjs(form.submissionDeadline))
  ) {
    errors.push("Expected delivery must be after the submission deadline");
  }

  if (!invitedVendorIds.length) errors.push("Select at least one vendor");

  const namedItems = lineItems.filter((item) => item.name?.trim());
  if (!namedItems.length) errors.push("Add at least one line item");

  namedItems.forEach((item, index) => {
    validateLineItem(item).forEach((msg) =>
      errors.push(`Item ${index + 1}: ${msg}`),
    );
  });

  return errors;
}
