import { socketEmitterService } from "@/modules/realtime/services/socket-emitter.service.mts";
import { SOCKET_EVENTS } from "@/modules/realtime/types/events.mts";
import type {
  ClarificationEventPayload,
  NegotiationMessagePayload,
  RfqEventPayload,
} from "@/modules/realtime/types/events.mts";

export function rfqRealtimeFire(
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
  if (!socketEmitterService.isReady()) return;
  socketEmitterService.emitRfqEvent(event, payload, options);
}

export function clarificationRealtimeFire(
  event:
    | typeof SOCKET_EVENTS.CLARIFICATION_NEW
    | typeof SOCKET_EVENTS.CLARIFICATION_ANSWERED
    | typeof SOCKET_EVENTS.CLARIFICATION_UPDATED,
  payload: ClarificationEventPayload,
): void {
  if (!socketEmitterService.isReady()) return;
  socketEmitterService.emitClarificationEvent(event, payload);
}

export function negotiationMessageRealtimeFire(
  payload: NegotiationMessagePayload,
): void {
  if (!socketEmitterService.isReady()) return;
  socketEmitterService.emitNegotiationMessage(payload);
}
