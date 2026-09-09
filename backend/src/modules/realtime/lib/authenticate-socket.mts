import type { Socket } from "socket.io";
import { authenticateAccessToken, AuthTokenError } from "@/lib/auth-token.mts";
import { resolveOrgPlanContext } from "@/lib/orgContext.mts";
import { realtimeLogger } from "@/lib/realtime-logger.mts";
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

function extractToken(socket: RealtimeSocket): string | undefined {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === "string" && authToken.trim()) {
    return authToken.trim();
  }

  const header = socket.handshake.headers.authorization;
  if (typeof header === "string" && header.startsWith("Bearer ")) {
    return header.slice(7).trim();
  }

  return undefined;
}

export async function authenticateSocket(
  socket: RealtimeSocket,
): Promise<void> {
  const token = extractToken(socket);
  try {
    const user = await authenticateAccessToken(token);
    // Re-check org status (suspend) on every socket connect.
    if (user.organizationId) {
      await resolveOrgPlanContext(user.organizationId);
    }
    socket.data.user = user;
    socket.data.joinedRfqIds = new Set();
    socket.data.joinedNegotiationIds = new Set();
  } catch (err) {
    const message =
      err instanceof AuthTokenError ? err.message : "Authentication failed";
    realtimeLogger.warn("Socket authentication failed", {
      socketId: socket.id,
      message,
    });
    throw new Error(message);
  }
}
