/**
 * Shared Socket.IO event contract for Bidmi.
 * Keep server and client payloads aligned with these constants.
 */

/** @typedef {'BUYER' | 'VENDOR'} ActorType */

/**
 * @typedef {Object} SocketNotificationPayload
 * @property {string} id
 * @property {string} userId
 * @property {string} title
 * @property {string} bodyText
 * @property {string|null} actionUrl
 * @property {boolean} isRead
 * @property {string|null} readAt
 * @property {string} createdAt
 */

/**
 * @typedef {Object} SocketUnreadCountPayload
 * @property {number} count
 */

export const SOCKET_EVENTS = {
  // Server → client
  NOTIFICATION_NEW: "notification:new",
  NOTIFICATION_UPDATED: "notification:updated",
  NOTIFICATION_DELETED: "notification:deleted",
  NOTIFICATION_UNREAD_COUNT: "notification:unread-count",

  NEGOTIATION_MESSAGE: "negotiation:message",
  NEGOTIATION_TYPING: "negotiation:typing",
  NEGOTIATION_READ: "negotiation:read",

  CLARIFICATION_NEW: "clarification:new",
  CLARIFICATION_ANSWERED: "clarification:answered",
  CLARIFICATION_UPDATED: "clarification:updated",

  RFQ_PUBLISHED: "rfq:published",
  RFQ_UPDATED: "rfq:updated",
  RFQ_CLOSED: "rfq:closed",
  RFQ_AWARDED: "rfq:awarded",
  RFQ_CANCELLED: "rfq:cancelled",
  RFQ_DELETED: "rfq:deleted",

  // Client → server
  ENTITY_JOIN: "entity:join",
  ENTITY_LEAVE: "entity:leave",
  NEGOTIATION_JOIN: "negotiation:join",
  NEGOTIATION_LEAVE: "negotiation:leave",
  NEGOTIATION_TYPING_START: "negotiation:typing:start",
  NEGOTIATION_TYPING_STOP: "negotiation:typing:stop",
  NEGOTIATION_MARK_READ: "negotiation:mark-read",
};

export const SOCKET_ROOM_PREFIX = {
  USER: "user",
  RFQ: "rfq",
  NEGOTIATION: "negotiation",
  BUYER_ORG: "buyer-org",
  VENDOR: "vendor",
};

/** @param {string} userId */
export function userRoom(userId) {
  return `${SOCKET_ROOM_PREFIX.USER}:${userId}`;
}

/** @param {string} rfqId */
export function rfqRoom(rfqId) {
  return `${SOCKET_ROOM_PREFIX.RFQ}:${rfqId}`;
}

/** @param {string} negotiationId */
export function negotiationRoom(negotiationId) {
  return `${SOCKET_ROOM_PREFIX.NEGOTIATION}:${negotiationId}`;
}

/** @param {string} vendorId */
export function vendorRoom(vendorId) {
  return `${SOCKET_ROOM_PREFIX.VENDOR}:${vendorId}`;
}
