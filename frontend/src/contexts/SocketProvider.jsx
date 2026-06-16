import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSelector } from "react-redux";
import { store } from "@redux/store";
import {
  connectSocket,
  disconnectSocket,
  getSocketInstance,
} from "@services/socket/socketClient";
import { registerSocketEventBridge } from "@services/socket/eventBridge";
import { SOCKET_EVENTS } from "@contracts/socket";

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const accessToken = useSelector((state) => state.auth?.accessToken);
  const [isConnected, setIsConnected] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [lastConnectedAt, setLastConnectedAt] = useState(null);
  const bridgeCleanupRef = useRef(null);

  useEffect(() => {
    if (!accessToken) {
      bridgeCleanupRef.current?.();
      bridgeCleanupRef.current = null;
      disconnectSocket();
      setIsConnected(false);
      setIsReconnecting(false);
      return undefined;
    }

    const socket = connectSocket(accessToken);
    if (!socket) return undefined;

    const onConnect = () => {
      setIsConnected(true);
      setIsReconnecting(false);
      setLastConnectedAt(new Date().toISOString());
    };

    const onDisconnect = () => {
      setIsConnected(false);
    };

    const onReconnectAttempt = () => {
      setIsReconnecting(true);
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.io.on("reconnect_attempt", onReconnectAttempt);
    socket.io.on("reconnect", onConnect);
    socket.io.on("reconnect_failed", () => setIsReconnecting(false));

    bridgeCleanupRef.current?.();
    bridgeCleanupRef.current = registerSocketEventBridge(socket, store);

    if (socket.connected) onConnect();

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.io.off("reconnect_attempt", onReconnectAttempt);
      socket.io.off("reconnect", onConnect);
      bridgeCleanupRef.current?.();
      bridgeCleanupRef.current = null;
    };
  }, [accessToken]);

  const joinRfqRoom = useCallback((rfqId) => {
    const socket = getSocketInstance();
    if (!socket?.connected || !rfqId) return;
    socket.emit(SOCKET_EVENTS.ENTITY_JOIN, { rfqId }, () => {});
  }, []);

  const leaveRfqRoom = useCallback((rfqId) => {
    const socket = getSocketInstance();
    if (!socket?.connected || !rfqId) return;
    socket.emit(SOCKET_EVENTS.ENTITY_LEAVE, { rfqId });
  }, []);

  const joinNegotiationRoom = useCallback((rfqId, negotiationId) => {
    const socket = getSocketInstance();
    if (!socket?.connected || !rfqId || !negotiationId) return;
    socket.emit(SOCKET_EVENTS.NEGOTIATION_JOIN, { rfqId, negotiationId }, () => {});
  }, []);

  const leaveNegotiationRoom = useCallback((rfqId, negotiationId) => {
    const socket = getSocketInstance();
    if (!socket?.connected || !rfqId || !negotiationId) return;
    socket.emit(SOCKET_EVENTS.NEGOTIATION_LEAVE, { rfqId, negotiationId });
  }, []);

  const value = useMemo(
    () => ({
      isConnected,
      isReconnecting,
      lastConnectedAt,
      joinRfqRoom,
      leaveRfqRoom,
      joinNegotiationRoom,
      leaveNegotiationRoom,
      getSocket: getSocketInstance,
    }),
    [
      isConnected,
      isReconnecting,
      lastConnectedAt,
      joinRfqRoom,
      leaveRfqRoom,
      joinNegotiationRoom,
      leaveNegotiationRoom,
    ],
  );

  return (
    <SocketContext.Provider value={value}>{children}</SocketContext.Provider>
  );
}

export default function useSocket() {
  const context = useContext(SocketContext);
  if (!context) {
    throw new Error("useSocket must be used within SocketProvider");
  }
  return context;
}
