import Constants from "@constants";
import dayjs from "dayjs";

function looksLikeHtml(value) {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  return (
    trimmed.startsWith("<!") ||
    trimmed.startsWith("<html") ||
    /<\/?[a-z][\s\S]*>/i.test(trimmed.slice(0, 200))
  );
}

function extractMessages(err) {
  if (!err) return null;

  if (Array.isArray(err.messages)) return err.messages;
  if (Array.isArray(err.data?.messages)) return err.data.messages;
  if (typeof err.message === "string") return [err.message];
  if (typeof err.data?.message === "string") return [err.data.message];

  return null;
}

class CommonHelpers {
  static errorHandler = (err) => {
    try {
      const status = err?.status ?? err?.response?.status ?? err?.data?.status;
      if (status === 429) {
        return "Too many requests. Please wait a moment and try again.";
      }

      const messages = extractMessages(err);
      if (!messages?.length) {
        return "Error occurred while processing your request";
      }

      const message = messages[0];
      let text;

      if (typeof message === "object") {
        if (message.errors) {
          text =
            message.errors.message ?? message.errors.msg ?? "Validation error";
        } else if (message.message) {
          text = message.message;
        } else if (message.error) {
          text =
            message.error?.message ?? message.error?.msg ?? "Unknown error";
        } else {
          text = String(message);
        }
      } else {
        text = String(message);
      }

      if (looksLikeHtml(text) || /too many requests/i.test(text)) {
        return "Too many requests. Please wait a moment and try again.";
      }

      const missing = err?.missing ?? err?.data?.missing ?? err?.data?.data?.missing;
      if (Array.isArray(missing) && missing.length) {
        return `${text}: ${missing.join(", ")}`;
      }

      return text;
    } catch {
      return "Error occurred while processing your request";
    }
  };

  static hasRole = (user, role) => {
    const validRoles = Object.values(Constants.Role);

    if (!validRoles.includes(role)) {
      return user?.role?.toUpperCase?.() === role?.toUpperCase?.();
    }
    return user?.role?.toUpperCase?.() === role;
  };

  static formatDate = (date) => {
    return dayjs(date).format("DD-MMM-YYYY");
  };
}

export default CommonHelpers;
