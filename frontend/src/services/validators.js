const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^[+0-9()\-\s]{7,20}$/;
const GST_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/;

import { RFQ_CATEGORIES } from "@constants/buyer";

const VENDOR_CATEGORIES = RFQ_CATEGORIES;

function normalize(value) {
  return typeof value === "string" ? value.trim() : value;
}

function required(value) {
  return normalize(value) ? null : "This field is required";
}

function minLength(value, min) {
  const text = normalize(value) ?? "";
  return text.length >= min ? null : `Must be at least ${min} characters`;
}

function email(value) {
  const text = normalize(value) ?? "";
  if (!text) return "This field is required";
  return EMAIL_RE.test(text) ? null : "Enter a valid email address";
}

function phone(value) {
  const text = normalize(value) ?? "";
  if (!text) return "This field is required";
  return PHONE_RE.test(text) ? null : "Enter a valid phone number";
}

function numberRange(value, min, max) {
  if (value === undefined || value === null || value === "") return null;
  const number = Number(value);
  if (Number.isNaN(number)) return "Enter a valid number";
  if (number < min || number > max) return `Must be between ${min} and ${max}`;
  return null;
}

function rfqForm(data = {}) {
  const errors = {};
  const title = normalize(data.title);
  const category = normalize(data.category);

  if (!title) errors.title = "This field is required";
  else if (title.length < 3) errors.title = "Must be at least 3 characters";

  if (!category) errors.category = "This field is required";

  return { errors };
}

const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/i;
const BANK_ACCOUNT_RE = /^[0-9]{9,18}$/;
const SWIFT_RE = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/i;

function vendorForm(data = {}) {
  const errors = {};
  const name = normalize(data.name);
  const legalName = normalize(data.legalName);
  const gst = normalize(data.gst);
  const pan = normalize(data.pan);
  const category = normalize(data.category);
  const categories = Array.isArray(data.categories)
    ? data.categories.map((item) => normalize(item)).filter(Boolean)
    : category
      ? [category]
      : [];
  const contactPerson = normalize(data.contactPerson);
  const emailValue = normalize(data.email);
  const secondaryEmail = normalize(data.secondaryEmail);
  const phoneValue = normalize(data.phone);
  const address = normalize(data.address);
  const location = normalize(data.location);
  const bankIfsc = normalize(data.bankIfscCode);
  const bankAccount = normalize(data.bankAccountNumber)?.replace(/\s/g, "");
  const bankSwift = normalize(data.bankSwiftCode);

  if (!name) errors.name = "Enter the Trading Name";
  else if (name.length < 3)
    errors.name = "Trading Name must be at least 3 characters";

  if (!legalName) errors.legalName = "Enter the Legal Name";

  if (!gst) errors.gst = "This field is required";
  else if (!GST_RE.test(gst)) errors.gst = "Enter a valid GST number";

  if (!pan) errors.pan = "This field is required";
  else if (!PAN_RE.test(pan)) errors.pan = "Enter a valid PAN";

  if (!categories.length) errors.categories = "Select at least one category";
  else if (categories.length > 20) {
    errors.categories = "Select at most 20 categories";
  }

  if (!contactPerson) errors.contactPerson = "This field is required";
  if (!emailValue) errors.email = "This field is required";
  else if (!EMAIL_RE.test(emailValue))
    errors.email = "Enter a valid email address";

  if (secondaryEmail) {
    if (!EMAIL_RE.test(secondaryEmail)) {
      errors.secondaryEmail = "Enter a valid email address";
    } else if (emailValue && secondaryEmail.toLowerCase() === emailValue.toLowerCase()) {
      errors.secondaryEmail = "Must be different from primary email";
    }
  }

  if (!phoneValue) errors.phone = "This field is required";
  else if (!PHONE_RE.test(phoneValue))
    errors.phone = "Enter a valid phone number";

  if (!address) errors.address = "This field is required";
  if (!location) errors.location = "This field is required";

  if (bankIfsc && !IFSC_RE.test(bankIfsc)) {
    errors.bankIfscCode = "Enter a valid IFSC (e.g. HDFC0001234)";
  }
  if (bankAccount && !BANK_ACCOUNT_RE.test(bankAccount)) {
    errors.bankAccountNumber = "Account number should be 9–18 digits";
  }
  if (bankSwift && !SWIFT_RE.test(bankSwift)) {
    errors.bankSwiftCode = "Enter a valid SWIFT / BIC code";
  }

  const ratingError = numberRange(data.rating, 0, 5);
  if (ratingError) errors.rating = ratingError;

  return { errors };
}

const validators = {
  email,
  phone,
  numberRange,
  rfqForm,
  vendorForm,
  VENDOR_CATEGORIES,
};

export { email, phone, numberRange, rfqForm, vendorForm, VENDOR_CATEGORIES };
export default validators;
