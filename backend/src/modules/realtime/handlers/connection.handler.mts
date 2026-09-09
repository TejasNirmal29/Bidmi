import type { Socket } from "socket.io";
import { realtimeLogger } from "@/lib/realtime-logger.mts";
import { authenticateSocket } from "@/modules/realtime/lib/authenticate-socket.mts";
import {
  buyerOrgRoom,
  userRoom,
  vendorRoom,
} from "@/modules/realtime/lib/rooms.mts";
import {
  cleanupEntityRooms,
  registerEntityRoomHandlers,
} from "@/modules/realtime/handlers/entity-room.handler.mts";
import {
  cleanupNegotiationRooms,
  registerNegotiationHandlers,
} from "@/modules/realtime/handlers/negotiation.handler.mts";
import type {
  ClientToServerEvents,
  InterServerEvents,
  ServerToClientEvents,
  SocketData,
} from "@/modules/realtime/types/events.mts";

type RealtimeSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;

export function registerConnectionHandler(socket: RealtimeSocket): void {
  const user = socket.data.user;

  void socket.join(userRoom(user.sub));
  if (user.actorType === "VENDOR" && user.vendorId) {
    void socket.join(vendorRoom(user.vendorId));
  }
  if (user.actorType === "BUYER" && user.organizationId) {
    void socket.join(buyerOrgRoom(user.organizationId));
  }

  realtimeLogger.info("Client connected", {
    socketId: socket.id,
    userId: user.sub,
    actorType: user.actorType,
  });

  registerEntityRoomHandlers(socket);
  registerNegotiationHandlers(socket);

  socket.on("disconnect", (reason) => {
    cleanupEntityRooms(socket);
    cleanupNegotiationRooms(socket);
    realtimeLogger.info("Client disconnected", {
      socketId: socket.id,
      userId: user.sub,
      reason,
    });
  });
}

export { authenticateSocket };
