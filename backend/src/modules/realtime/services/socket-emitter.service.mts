import type { Server } from "socket.io";
import { realtimeLogger } from "@/lib/realtime-logger.mts";
import {
  buyerOrgRoom,
  negotiationRoom,
  rfqRoom,
  userRoom,
  vendorRoom,
} from "@/modules/realtime/lib/rooms.mts";
import type {
  ClarificationEventPayload,
  NegotiationMessagePayload,
  NegotiationReadPayload,
  NegotiationTypingPayload,
  NotificationSocketPayload,
  RfqEventPayload,
  ServerToClientEvent,
  ServerToClientEvents,
  UnreadCountPayload,
} from "@/modules/realtime/types/events.mts";
import { SOCKET_EVENTS } from "@/modules/realtime/types/events.mts";

type EventPayload<E extends ServerToClientEvent> = Parameters<
  ServerToClientEvents[E]
>[0];

class SocketEmitterService {
  private io: Server<ServerToClientEvents> | null = null;

  init(io: Server<ServerToClientEvents>): void {
    this.io = io;
    realtimeLogger.info("Socket emitter initialized");
  }

  isReady(): boolean {
    return this.io !== null;
  }

  private getIo(): Server<ServerToClientEvents> {
    if (!this.io) {
      throw new Error("Socket.IO server is not initialized");
    }
    return this.io;
  }

  private emitSafe(
    room: string,
    event: ServerToClientEvent,
    payload: unknown,
  ): void {
    if (!this.io) return;
    try {
      this.getIo().to(room).emit(event, payload as never);
      realtimeLogger.info("Event emitted", { room, event });
    } catch (err) {
      realtimeLogger.error("Event emission failed", {
        room,
        event,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  emitToUser<E extends ServerToClientEvent>(
    userId: string,
    event: E,
    payload: EventPayload<E>,
  ): void {
    this.emitSafe(userRoom(userId), event, payload);
  }

  emitToUsers<E extends ServerToClientEvent>(
    userIds: string[],
    event: E,
    payload: EventPayload<E>,
  ): void {
    const unique = [...new Set(userIds)];
    for (const userId of unique) {
      this.emitToUser(userId, event, payload);
    }
  }

  emitToRfq<E extends ServerToClientEvent>(
    rfqId: string,
    event: E,
    payload: EventPayload<E>,
  ): void {
    this.emitSafe(rfqRoom(rfqId), event, payload);
  }

  emitToNegotiation<E extends ServerToClientEvent>(
    negotiationId: string,
    event: E,
    payload: EventPayload<E>,
  ): void {
    this.emitSafe(negotiationRoom(negotiationId), event, payload);
  }

  emitToVendorOrg<E extends ServerToClientEvent>(
    vendorId: string,
    event: E,
    payload: EventPayload<E>,
  ): void {
    this.emitSafe(vendorRoom(vendorId), event, payload);
  }

  emitToBuyerOrg<E extends ServerToClientEvent>(
    organizationId: string,
    event: E,
    payload: EventPayload<E>,
  ): void {
    this.emitSafe(buyerOrgRoom(organizationId), event, payload);
  }

  emitNotificationNew(
    userId: string,
    notification: NotificationSocketPayload,
  ): void {
    this.emitToUser(userId, SOCKET_EVENTS.NOTIFICATION_NEW, notification);
  }

  emitNotificationUpdated(
    userId: string,
    notification: NotificationSocketPayload,
  ): void {
    this.emitToUser(userId, SOCKET_EVENTS.NOTIFICATION_UPDATED, notification);
  }

  emitNotificationDeleted(userId: string, notificationId: string): void {
    this.emitToUser(userId, SOCKET_EVENTS.NOTIFICATION_DELETED, {
      id: notificationId,
    });
  }

  emitUnreadCount(userId: string, count: number): void {
    const payload: UnreadCountPayload = { count };
    this.emitToUser(userId, SOCKET_EVENTS.NOTIFICATION_UNREAD_COUNT, payload);
  }

  emitRfqEvent(
    event:
      | typeof SOCKET_EVENTS.RFQ_PUBLISHED
      | typeof SOCKET_EVENTS.RFQ_UPDATED
      | typeof SOCKET_EVENTS.RFQ_CLOSED
      | typeof SOCKET_EVENTS.RFQ_AWARDED
      | typeof SOCKET_EVENTS.RFQ_CANCELLED
      | typeof SOCKET_EVENTS.RFQ_DELETED,
    payload: RfqEventPayload,
    options?: { vendorIds?: string[] },
  ): void {
    this.emitToRfq(payload.rfqId, event, payload);
    // Fan out to vendor org rooms so Invitations list refreshes without
    // requiring the vendor to already be on the RFQ detail page.
    for (const vendorId of options?.vendorIds ?? []) {
      if (!vendorId) continue;
      this.emitToVendorOrg(vendorId, event, payload);
    }
  }

  emitClarificationEvent(
    event:
      | typeof SOCKET_EVENTS.CLARIFICATION_NEW
      | typeof SOCKET_EVENTS.CLARIFICATION_ANSWERED
      | typeof SOCKET_EVENTS.CLARIFICATION_UPDATED,
    payload: ClarificationEventPayload,
  ): void {
    this.emitToRfq(payload.rfqId, event, payload);
  }

  emitNegotiationMessage(payload: NegotiationMessagePayload): void {
    this.emitToNegotiation(
      payload.negotiationId,
      SOCKET_EVENTS.NEGOTIATION_MESSAGE,
      payload,
    );
  }

  emitNegotiationTyping(payload: NegotiationTypingPayload): void {
    this.emitToNegotiation(
      payload.negotiationId,
      SOCKET_EVENTS.NEGOTIATION_TYPING,
      payload,
    );
  }

  emitNegotiationRead(payload: NegotiationReadPayload): void {
    this.emitToNegotiation(
      payload.negotiationId,
      SOCKET_EVENTS.NEGOTIATION_READ,
      payload,
    );
  }
}

export const socketEmitterService = new SocketEmitterService();
