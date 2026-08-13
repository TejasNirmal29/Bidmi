import type { JWTPayload } from "@/modules/auth/interface.mts";

export const SOCKET_EVENTS = {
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

  ENTITY_JOIN: "entity:join",
  ENTITY_LEAVE: "entity:leave",
  NEGOTIATION_JOIN: "negotiation:join",
  NEGOTIATION_LEAVE: "negotiation:leave",
  NEGOTIATION_TYPING_START: "negotiation:typing:start",
  NEGOTIATION_TYPING_STOP: "negotiation:typing:stop",
  NEGOTIATION_MARK_READ: "negotiation:mark-read",
} as const;

export type ServerToClientEvent =
  | typeof SOCKET_EVENTS.NOTIFICATION_NEW
  | typeof SOCKET_EVENTS.NOTIFICATION_UPDATED
  | typeof SOCKET_EVENTS.NOTIFICATION_DELETED
  | typeof SOCKET_EVENTS.NOTIFICATION_UNREAD_COUNT
  | typeof SOCKET_EVENTS.NEGOTIATION_MESSAGE
  | typeof SOCKET_EVENTS.NEGOTIATION_TYPING
  | typeof SOCKET_EVENTS.NEGOTIATION_READ
  | typeof SOCKET_EVENTS.CLARIFICATION_NEW
  | typeof SOCKET_EVENTS.CLARIFICATION_ANSWERED
  | typeof SOCKET_EVENTS.CLARIFICATION_UPDATED
  | typeof SOCKET_EVENTS.RFQ_PUBLISHED
  | typeof SOCKET_EVENTS.RFQ_UPDATED
  | typeof SOCKET_EVENTS.RFQ_CLOSED
  | typeof SOCKET_EVENTS.RFQ_AWARDED
  | typeof SOCKET_EVENTS.RFQ_CANCELLED
  | typeof SOCKET_EVENTS.RFQ_DELETED;

export type ClientToServerEvent =
  | typeof SOCKET_EVENTS.ENTITY_JOIN
  | typeof SOCKET_EVENTS.ENTITY_LEAVE
  | typeof SOCKET_EVENTS.NEGOTIATION_JOIN
  | typeof SOCKET_EVENTS.NEGOTIATION_LEAVE
  | typeof SOCKET_EVENTS.NEGOTIATION_TYPING_START
  | typeof SOCKET_EVENTS.NEGOTIATION_TYPING_STOP
  | typeof SOCKET_EVENTS.NEGOTIATION_MARK_READ;

export interface NotificationSocketPayload {
  id: string;
  userId: string;
  title: string;
  bodyText: string;
  actionUrl: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface UnreadCountPayload {
  count: number;
}

export interface RfqEventPayload {
  rfqId: string;
  rfqCode?: string;
  status?: string;
  title?: string;
  updatedAt?: string;
}

export interface ClarificationEventPayload {
  rfqId: string;
  clarificationId: string;
  status?: string;
  vendorId?: string;
}

export interface NegotiationMessagePayload {
  rfqId: string;
  negotiationId: string;
  message: {
    id: string;
    messageText: string;
    authorType: "BUYER" | "VENDOR";
    authorUserId: string;
    createdAt: string;
    attachmentUrl?: string | null;
  };
}

export interface NegotiationTypingPayload {
  rfqId: string;
  negotiationId: string;
  userId: string;
  userName: string;
  actorType: JWTPayload["actorType"];
  isTyping: boolean;
}

export interface NegotiationReadPayload {
  rfqId: string;
  negotiationId: string;
  userId: string;
  actorType: JWTPayload["actorType"];
  readAt: string;
  lastMessageId?: string;
}

export interface EntityJoinPayload {
  rfqId: string;
}

export interface NegotiationJoinPayload {
  rfqId: string;
  negotiationId: string;
}

export interface NegotiationMarkReadPayload {
  rfqId: string;
  negotiationId: string;
  lastMessageId?: string;
}

export interface ServerToClientEvents {
  [SOCKET_EVENTS.NOTIFICATION_NEW]: (payload: NotificationSocketPayload) => void;
  [SOCKET_EVENTS.NOTIFICATION_UPDATED]: (
    payload: NotificationSocketPayload,
  ) => void;
  [SOCKET_EVENTS.NOTIFICATION_DELETED]: (payload: { id: string }) => void;
  [SOCKET_EVENTS.NOTIFICATION_UNREAD_COUNT]: (
    payload: UnreadCountPayload,
  ) => void;
  [SOCKET_EVENTS.NEGOTIATION_MESSAGE]: (
    payload: NegotiationMessagePayload,
  ) => void;
  [SOCKET_EVENTS.NEGOTIATION_TYPING]: (
    payload: NegotiationTypingPayload,
  ) => void;
  [SOCKET_EVENTS.NEGOTIATION_READ]: (payload: NegotiationReadPayload) => void;
  [SOCKET_EVENTS.CLARIFICATION_NEW]: (
    payload: ClarificationEventPayload,
  ) => void;
  [SOCKET_EVENTS.CLARIFICATION_ANSWERED]: (
    payload: ClarificationEventPayload,
  ) => void;
  [SOCKET_EVENTS.CLARIFICATION_UPDATED]: (
    payload: ClarificationEventPayload,
  ) => void;
  [SOCKET_EVENTS.RFQ_PUBLISHED]: (payload: RfqEventPayload) => void;
  [SOCKET_EVENTS.RFQ_UPDATED]: (payload: RfqEventPayload) => void;
  [SOCKET_EVENTS.RFQ_CLOSED]: (payload: RfqEventPayload) => void;
  [SOCKET_EVENTS.RFQ_AWARDED]: (payload: RfqEventPayload) => void;
  [SOCKET_EVENTS.RFQ_CANCELLED]: (payload: RfqEventPayload) => void;
  [SOCKET_EVENTS.RFQ_DELETED]: (payload: RfqEventPayload) => void;
}

export interface ClientToServerEvents {
  [SOCKET_EVENTS.ENTITY_JOIN]: (
    payload: EntityJoinPayload,
    ack?: (result: { ok: boolean; error?: string }) => void,
  ) => void;
  [SOCKET_EVENTS.ENTITY_LEAVE]: (payload: EntityJoinPayload) => void;
  [SOCKET_EVENTS.NEGOTIATION_JOIN]: (
    payload: NegotiationJoinPayload,
    ack?: (result: { ok: boolean; error?: string }) => void,
  ) => void;
  [SOCKET_EVENTS.NEGOTIATION_LEAVE]: (payload: NegotiationJoinPayload) => void;
  [SOCKET_EVENTS.NEGOTIATION_TYPING_START]: (
    payload: NegotiationJoinPayload,
  ) => void;
  [SOCKET_EVENTS.NEGOTIATION_TYPING_STOP]: (
    payload: NegotiationJoinPayload,
  ) => void;
  [SOCKET_EVENTS.NEGOTIATION_MARK_READ]: (
    payload: NegotiationMarkReadPayload,
  ) => void;
}

export interface InterServerEvents {
  ping: () => void;
}

export interface SocketData {
  user: JWTPayload;
  joinedRfqIds: Set<string>;
  joinedNegotiationIds: Set<string>;
}
