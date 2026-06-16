/**
 * Normalize in-app notification action URLs for react-router navigation.
 */
export function resolveNotificationActionUrl(actionUrl) {
  if (!actionUrl || typeof actionUrl !== "string") return null;

  const trimmed = actionUrl.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      return `${url.pathname}${url.search}${url.hash}`;
    } catch {
      return null;
    }
  }

  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}
