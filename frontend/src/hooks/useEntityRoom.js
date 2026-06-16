import { useEffect } from "react";
import useSocket from "@contexts/SocketProvider";

export default function useEntityRoom(rfqId, enabled = true) {
  const { joinRfqRoom, leaveRfqRoom, isConnected } = useSocket();

  useEffect(() => {
    if (!enabled || !rfqId || !isConnected) return undefined;
    joinRfqRoom(rfqId);
    return () => leaveRfqRoom(rfqId);
  }, [enabled, rfqId, isConnected, joinRfqRoom, leaveRfqRoom]);
}

export function useNegotiationRoom(rfqId, negotiationId, enabled = true) {
  const { joinNegotiationRoom, leaveNegotiationRoom, isConnected } = useSocket();

  useEffect(() => {
    if (!enabled || !rfqId || !negotiationId || !isConnected) return undefined;
    joinNegotiationRoom(rfqId, negotiationId);
    return () => leaveNegotiationRoom(rfqId, negotiationId);
  }, [
    enabled,
    rfqId,
    negotiationId,
    isConnected,
    joinNegotiationRoom,
    leaveNegotiationRoom,
  ]);
}
