import type { Socket } from "socket.io";
import { z } from "zod";
import { runWithOrganization } from "@/lib/orgAls.mts";
import { realtimeLogger } from "@/lib/realtime-logger.mts";
import { rfqRepository } from "@/modules/rfq/repository.mts";
import { vendorCanAccessRfq } from "@/modules/shared/lib/rfq-visibility.mts";
import { rfqRoom } from "@/modules/realtime/lib/rooms.mts";
import type {
  ClientToServerEvents,
  InterServerEvents,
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

const entityJoinSchema = z.object({
  rfqId: z.string().min(1),
});

export function registerEntityRoomHandlers(socket: RealtimeSocket): void {
  socket.on(SOCKET_EVENTS.ENTITY_JOIN, async (payload, ack) => {
    const parsed = entityJoinSchema.safeParse(payload);
    if (!parsed.success) {
      ack?.({ ok: false, error: "Invalid payload" });
      return;
    }

    const { rfqId } = parsed.data;
    const user = socket.data.user;

    try {
      await runWithOrganization(user.organizationId ?? null, async () => {
        const rfq = await rfqRepository.findById(rfqId);
        if (!rfq) {
          ack?.({ ok: false, error: "RFQ not found" });
          return;
        }

        if (user.actorType === "VENDOR") {
          if (
            !user.vendorId ||
            !vendorCanAccessRfq(rfq, user.vendorId, user.organizationId)
          ) {
            ack?.({ ok: false, error: "Forbidden" });
            return;
          }
        } else if (user.actorType === "BUYER") {
          if (
            !user.organizationId ||
            rfq.organizationId !== user.organizationId
          ) {
            ack?.({ ok: false, error: "Forbidden" });
            return;
          }
        } else {
          ack?.({ ok: false, error: "Forbidden" });
          return;
        }

        await socket.join(rfqRoom(rfqId));
        socket.data.joinedRfqIds.add(rfqId);
        realtimeLogger.info("Joined RFQ room", {
          userId: user.sub,
          rfqId,
          socketId: socket.id,
        });
        ack?.({ ok: true });
      });
    } catch (err) {
      realtimeLogger.error("RFQ room join failed", {
        userId: user.sub,
        rfqId,
        error: err instanceof Error ? err.message : String(err),
      });
      ack?.({ ok: false, error: "Failed to join room" });
    }
  });

  socket.on(SOCKET_EVENTS.ENTITY_LEAVE, (payload) => {
    const parsed = entityJoinSchema.safeParse(payload);
    if (!parsed.success) return;

    const { rfqId } = parsed.data;
    void socket.leave(rfqRoom(rfqId));
    socket.data.joinedRfqIds.delete(rfqId);
    realtimeLogger.info("Left RFQ room", {
      userId: socket.data.user.sub,
      rfqId,
      socketId: socket.id,
    });
  });
}

export function cleanupEntityRooms(socket: RealtimeSocket): void {
  for (const rfqId of socket.data.joinedRfqIds) {
    void socket.leave(rfqRoom(rfqId));
  }
  socket.data.joinedRfqIds.clear();
}
