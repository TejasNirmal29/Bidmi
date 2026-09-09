import { io } from "socket.io-client";
import { SOCKET_EVENTS } from "@contracts/socket";

export { SOCKET_EVENTS };

function normalizeSocketBaseUrl() {
  // In Vite dev, use same-origin so `/socket.io` goes through the Vite WS proxy
  // (see vite.config.js). Direct `ws://localhost:5000` often fails in the browser
  // even though HTTP/API to :5000 works.
  if (import.meta.env.DEV) {
    return undefined;
  }

  const configured = import.meta.env.VITE_BASE_URL?.trim();
  if (configured) {
    return configured.replace(/\/api\/v1\/?$/, "").replace(/\/$/, "");
  }
  return undefined;
}

let socketInstance = null;
let currentToken = null;

export function getSocketInstance() {
  return socketInstance;
}

export function connectSocket(accessToken) {
  if (!accessToken) {
    disconnectSocket();
    return null;
  }

  if (socketInstance?.connected && currentToken === accessToken) {
    return socketInstance;
  }

  disconnectSocket();

  const url = normalizeSocketBaseUrl();
  socketInstance = io(url, {
    auth: { token: accessToken },
    transports: ["websocket", "polling"],
    autoConnect: true,
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    randomizationFactor: 0.5,
    timeout: 20000,
  });

  currentToken = accessToken;
  return socketInstance;
}

export function disconnectSocket() {
  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
  }
  currentToken = null;
}
