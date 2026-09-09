import type { Socket } from "socket.io";
import { z } from "zod";
import { runWithOrganization } from "@/lib/orgAls.mts";
import { realtimeLogger } from "@/lib/realtime-logger.mts";
import { negotiationRepository } from "@/modules/negotiation/repository.mts";
import { negotiationRoom } from "@/modules/realtime/lib/rooms.mts";
import { socketEmitterService } from "@/modules/realtime/services/socket-emitter.service.mts";
import type {
  ClientToServerEvents,
  InterServerEvents,
  NegotiationReadPayload,
  NegotiationTypingPayload,
  ServerToClientEvents,
  SocketData,
} from "@/modules/realtime/types/events.mts";
import { SOCKET_EVENTS } from "@/modules/realtime/types/events.mts";

type RealtimeSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

const negotiationJoinSchema = z.object({
  rfqId: z.string().min(1),
  negotiationId: z.string().min(1),
});

const negotiationReadSchema = negotiationJoinSchema.extend({
  lastMessageId: z.string().optional(),
});

async function assertNegotiationAccess(
  socket: RealtimeSocket,
  rfqId: string,
  negotiationId: string,
): Promise<boolean> {
  const user = socket.data.user;
  return runWithOrganization(user.organizationId ?? null, async () => {
    const negotiation = await negotiationRepository.findById(negotiationId);
    if (!negotiation || negotiation.rfqId !== rfqId) return false;

    if (
      !user.organizationId ||
      !negotiation.organizationId ||
      negotiation.organizationId !== user.organizationId
    ) {
      return false;
    }

    if (user.actorType === "BUYER") {
      return true;
    }
    if (user.actorType === "VENDOR") {
      return user.vendorId === negotiation.vendorId;
    }
    return false;
  });
}

export function registerNegotiationHandlers(socket: RealtimeSocket): void {
  socket.on(SOCKET_EVENTS.NEGOTIATION_JOIN, async (payload, ack) => {
    const parsed = negotiationJoinSchema.safeParse(payload);
    if (!parsed.success) {
      ack?.({ ok: false, error: "Invalid payload" });
      return;
    }

    const { rfqId, negotiationId } = parsed.data;
    const allowed = await assertNegotiationAccess(socket, rfqId, negotiationId);
    if (!allowed) {
      ack?.({ ok: false, error: "Forbidden" });
      return;
    }

    await socket.join(negotiationRoom(negotiationId));
    socket.data.joinedNegotiationIds.add(negotiationId);
    realtimeLogger.info("Joined negotiation room", {
      userId: socket.data.user.sub,
      negotiationId,
    });
    ack?.({ ok: true });
  });

  socket.on(SOCKET_EVENTS.NEGOTIATION_LEAVE, async (payload) => {
    const parsed = negotiationJoinSchema.safeParse(payload);
    if (!parsed.success) return;
    await socket.leave(negotiationRoom(parsed.data.negotiationId));
    socket.data.joinedNegotiationIds.delete(parsed.data.negotiationId);
  });

  const relayTyping = async (
    payload: unknown,
    isTyping: boolean,
  ): Promise<void> => {
    const parsed = negotiationJoinSchema.safeParse(payload);
    if (!parsed.success) return;

    const { rfqId, negotiationId } = parsed.data;
    const allowed = await assertNegotiationAccess(socket, rfqId, negotiationId);
    if (!allowed) return;

    const typingPayload: NegotiationTypingPayload = {
      rfqId,
      negotiationId,
      userId: socket.data.user.sub,
      userName: socket.data.user.name,
      actorType: socket.data.user.actorType,
      isTyping,
    };
    socketEmitterService.emitNegotiationTyping(typingPayload);
  };

  socket.on(SOCKET_EVENTS.NEGOTIATION_TYPING_START, (payload) => {
    void relayTyping(payload, true);
  });

  socket.on(SOCKET_EVENTS.NEGOTIATION_TYPING_STOP, (payload) => {
    void relayTyping(payload, false);
  });

  socket.on(SOCKET_EVENTS.NEGOTIATION_MARK_READ, async (payload) => {
    const parsed = negotiationReadSchema.safeParse(payload);
    if (!parsed.success) return;

    const { rfqId, negotiationId, lastMessageId } = parsed.data;
    const allowed = await assertNegotiationAccess(socket, rfqId, negotiationId);
    if (!allowed) return;

    const readPayload: NegotiationReadPayload = {
      rfqId,
      negotiationId,
      userId: socket.data.user.sub,
      actorType: socket.data.user.actorType,
      readAt: new Date().toISOString(),
      lastMessageId,
    };
    socketEmitterService.emitNegotiationRead(readPayload);
  });
}

export function cleanupNegotiationRooms(socket: RealtimeSocket): void {
  for (const negotiationId of socket.data.joinedNegotiationIds) {
    void socket.leave(negotiationRoom(negotiationId));
  }
  socket.data.joinedNegotiationIds.clear();
}
