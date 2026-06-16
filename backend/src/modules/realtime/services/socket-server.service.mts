import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { realtimeLogger } from "@/lib/realtime-logger.mts";
import {
  authenticateSocket,
  registerConnectionHandler,
} from "@/modules/realtime/handlers/connection.handler.mts";
import { socketEmitterService } from "@/modules/realtime/services/socket-emitter.service.mts";
import type {
  ClientToServerEvents,
  InterServerEvents,
  ServerToClientEvents,
  SocketData,
} from "@/modules/realtime/types/events.mts";

export function initRealtimeServer(
  httpServer: HttpServer,
  corsOrigin: string | string[] | undefined,
): Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
> {
  const io = new Server<
    ClientToServerEvents,
    ServerToClientEvents,
    InterServerEvents,
    SocketData
  >(httpServer, {
    cors: {
      origin: corsOrigin ?? true,
      credentials: true,
    },
    transports: ["websocket", "polling"],
    pingInterval: 25000,
    pingTimeout: 20000,
    connectionStateRecovery: {
      maxDisconnectionDuration: 2 * 60 * 1000,
      skipMiddlewares: false,
    },
  });

  io.use(async (socket, next) => {
    try {
      await authenticateSocket(socket);
      next();
    } catch (err) {
      next(err instanceof Error ? err : new Error("Authentication failed"));
    }
  });

  io.on("connection", (socket) => {
    registerConnectionHandler(socket);
  });

  io.engine.on("connection_error", (err) => {
    realtimeLogger.warn("Engine connection error", {
      code: err.code,
      message: err.message,
    });
  });

  socketEmitterService.init(io);

  realtimeLogger.info("Socket.IO server initialized", {
    corsOrigin: corsOrigin ?? "dynamic",
  });

  return io;
}

// Fix typo - ClientToClientEvents should be ClientToServerEvents
export type RealtimeServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  InterServerEvents,
  SocketData
>;
