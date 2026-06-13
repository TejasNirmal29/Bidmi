import Constants from "@constants";
import dayjs from "dayjs";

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
      const messages = extractMessages(err);
      if (!messages?.length) {
        return "Error occurred while processing your request";
      }

      const message = messages[0];

      if (typeof message === "object") {
        if (message.errors) {
          return (
            message.errors.message ?? message.errors.msg ?? "Validation error"
          );
        }

        if (message.message) {
          return message.message;
        }

        if (message.error) {
          return (
            message.error?.message ?? message.error?.msg ?? "Unknown error"
          );
        }
      }

      return String(message);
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
