import { AppError } from "@/middlewares/error.middleware.mts";

const ADDRESS_HEADER_FIELDS = ["from", "to", "cc", "bcc", "replyTo", "sender"] as const;
const MAX_ADDRESS_TEXT_LENGTH = 1024;
const MAX_ADDRESS_HEADER_TEXT_LENGTH = 4096;
const MAX_ADDRESS_PARTS = 100;
const MAX_ADDRESS_DEPTH = 5;

/**
 * Bound recipient/header text before handing it to Nodemailer's address parser.
 * App-managed email addresses are already validated at 200-254 characters;
 * this also protects sends that encounter legacy or malformed database rows.
 */
export function assertMailAddressHeaders(options: unknown): void {
  if (!options || typeof options !== "object") {
    throw new AppError("Email address details are invalid.", 400);
  }

  const fields = options as Record<string, unknown>;
  let totalTextLength = 0;
  let partCount = 0;

  const addText = (value: string) => {
    partCount += 1;
    totalTextLength += value.length;
    if (
      value.length > MAX_ADDRESS_TEXT_LENGTH ||
      totalTextLength > MAX_ADDRESS_HEADER_TEXT_LENGTH ||
      partCount > MAX_ADDRESS_PARTS
    ) {
      throw new AppError("Email address details are invalid.", 400);
    }
  };

  const visit = (value: unknown, depth = 0): void => {
    if (value == null) return;
    if (depth > MAX_ADDRESS_DEPTH) {
      throw new AppError("Email address details are invalid.", 400);
    }
    if (typeof value === "string") {
      addText(value);
      return;
    }
    if (Array.isArray(value)) {
      if (partCount + value.length > MAX_ADDRESS_PARTS) {
        throw new AppError("Email address details are invalid.", 400);
      }
      for (const item of value) visit(item, depth + 1);
      return;
    }
    if (typeof value !== "object") {
      throw new AppError("Email address details are invalid.", 400);
    }

    const address = value as Record<string, unknown>;
    visit(address.address, depth + 1);
    visit(address.name, depth + 1);
    visit(address.group, depth + 1);
  };

  for (const field of ADDRESS_HEADER_FIELDS) visit(fields[field]);
}
