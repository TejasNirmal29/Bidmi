import { baseApi } from "@redux/api/baseApi";
import { SOCKET_EVENTS } from "@contracts/socket";

const RFQ_LIST_TAGS = [{ type: "Rfqs", id: "LIST" }];
const NEGOTIATION_TAGS = [
  { type: "Negotiations", id: "BUYER_LIST" },
  { type: "Negotiations", id: "VENDOR_LIST" },
];
const NOTIFICATION_TAGS = [
  { type: "Notifications", id: "LIST" },
  { type: "Notifications", id: "COUNT" },
];

const INVALIDATE_DEBOUNCE_MS = 400;

export function registerSocketEventBridge(socket, store, handlers = {}) {
  if (!socket) return () => {};

  const dispatch = store.dispatch;
  let rfqInvalidateTimer = null;
  const pendingRfqIds = new Set();
  let negotiationInvalidateTimer = null;

  const flushRfqInvalidations = () => {
    rfqInvalidateTimer = null;
    const tags = [...pendingRfqIds].map((id) => ({ type: "Rfq", id }));
    pendingRfqIds.clear();
    if (!tags.length) return;
    dispatch(
      baseApi.util.invalidateTags([
        ...tags,
        ...tags.map(({ id }) => ({ type: "Rfq", id: `${id}-vendor-result` })),
        ...RFQ_LIST_TAGS,
        { type: "Quotations", id: "LIST" },
        { type: "VendorInvitations", id: "LIST" },
        { type: "PurchaseOrders", id: "LIST" },
        { type: "VendorAwards", id: "LIST" },
        { type: "VendorEvaluationResults", id: "LIST" },
      ]),
    );
  };

  const scheduleRfqInvalidation = (rfqId) => {
    if (!rfqId) return;
    pendingRfqIds.add(rfqId);
    if (rfqInvalidateTimer) clearTimeout(rfqInvalidateTimer);
    rfqInvalidateTimer = setTimeout(flushRfqInvalidations, INVALIDATE_DEBOUNCE_MS);
  };

  const invalidateNegotiations = (rfqId) => {
    if (negotiationInvalidateTimer) clearTimeout(negotiationInvalidateTimer);
    negotiationInvalidateTimer = setTimeout(() => {
      negotiationInvalidateTimer = null;
      const tags = [...NEGOTIATION_TAGS];
      if (rfqId) {
        tags.push({ type: "Rfq", id: `${rfqId}-negotiations` });
      }
      dispatch(baseApi.util.invalidateTags(tags));
    }, INVALIDATE_DEBOUNCE_MS);
  };

  const onNotificationNew = (payload) => {
    handlers.onNotificationNew?.(payload);
    dispatch(baseApi.util.invalidateTags(NOTIFICATION_TAGS));
  };

  const onNotificationUpdated = (payload) => {
    handlers.onNotificationUpdated?.(payload);
    dispatch(baseApi.util.invalidateTags(NOTIFICATION_TAGS));
  };

  const onNotificationDeleted = (payload) => {
    handlers.onNotificationDeleted?.(payload);
    dispatch(baseApi.util.invalidateTags(NOTIFICATION_TAGS));
  };

  const onUnreadCount = (payload) => {
    handlers.onUnreadCount?.(payload);
  };

  const onRfqEvent = (payload) => {
    handlers.onRfqEvent?.(payload);
    scheduleRfqInvalidation(payload?.rfqId);
  };

  const onClarificationEvent = (payload) => {
    handlers.onClarificationEvent?.(payload);
    scheduleRfqInvalidation(payload?.rfqId);
  };

  const onNegotiationMessage = (payload) => {
    handlers.onNegotiationMessage?.(payload);
    invalidateNegotiations(payload?.rfqId);
  };

  const onNegotiationTyping = (payload) => {
    handlers.onNegotiationTyping?.(payload);
  };

  const onNegotiationRead = (payload) => {
    handlers.onNegotiationRead?.(payload);
  };

  socket.on(SOCKET_EVENTS.NOTIFICATION_NEW, onNotificationNew);
  socket.on(SOCKET_EVENTS.NOTIFICATION_UPDATED, onNotificationUpdated);
  socket.on(SOCKET_EVENTS.NOTIFICATION_DELETED, onNotificationDeleted);
  socket.on(SOCKET_EVENTS.NOTIFICATION_UNREAD_COUNT, onUnreadCount);

  socket.on(SOCKET_EVENTS.RFQ_PUBLISHED, onRfqEvent);
  socket.on(SOCKET_EVENTS.RFQ_UPDATED, onRfqEvent);
  socket.on(SOCKET_EVENTS.RFQ_CLOSED, onRfqEvent);
  socket.on(SOCKET_EVENTS.RFQ_AWARDED, onRfqEvent);
  socket.on(SOCKET_EVENTS.RFQ_CANCELLED, onRfqEvent);
  socket.on(SOCKET_EVENTS.RFQ_DELETED, onRfqEvent);

  socket.on(SOCKET_EVENTS.CLARIFICATION_NEW, onClarificationEvent);
  socket.on(SOCKET_EVENTS.CLARIFICATION_ANSWERED, onClarificationEvent);
  socket.on(SOCKET_EVENTS.CLARIFICATION_UPDATED, onClarificationEvent);

  socket.on(SOCKET_EVENTS.NEGOTIATION_MESSAGE, onNegotiationMessage);
  socket.on(SOCKET_EVENTS.NEGOTIATION_TYPING, onNegotiationTyping);
  socket.on(SOCKET_EVENTS.NEGOTIATION_READ, onNegotiationRead);

  return () => {
    if (rfqInvalidateTimer) clearTimeout(rfqInvalidateTimer);
    if (negotiationInvalidateTimer) clearTimeout(negotiationInvalidateTimer);
    socket.off(SOCKET_EVENTS.NOTIFICATION_NEW, onNotificationNew);
    socket.off(SOCKET_EVENTS.NOTIFICATION_UPDATED, onNotificationUpdated);
    socket.off(SOCKET_EVENTS.NOTIFICATION_DELETED, onNotificationDeleted);
    socket.off(SOCKET_EVENTS.NOTIFICATION_UNREAD_COUNT, onUnreadCount);
    socket.off(SOCKET_EVENTS.RFQ_PUBLISHED, onRfqEvent);
    socket.off(SOCKET_EVENTS.RFQ_UPDATED, onRfqEvent);
    socket.off(SOCKET_EVENTS.RFQ_CLOSED, onRfqEvent);
    socket.off(SOCKET_EVENTS.RFQ_AWARDED, onRfqEvent);
    socket.off(SOCKET_EVENTS.RFQ_CANCELLED, onRfqEvent);
    socket.off(SOCKET_EVENTS.RFQ_DELETED, onRfqEvent);
    socket.off(SOCKET_EVENTS.CLARIFICATION_NEW, onClarificationEvent);
    socket.off(SOCKET_EVENTS.CLARIFICATION_ANSWERED, onClarificationEvent);
    socket.off(SOCKET_EVENTS.CLARIFICATION_UPDATED, onClarificationEvent);
    socket.off(SOCKET_EVENTS.NEGOTIATION_MESSAGE, onNegotiationMessage);
    socket.off(SOCKET_EVENTS.NEGOTIATION_TYPING, onNegotiationTyping);
    socket.off(SOCKET_EVENTS.NEGOTIATION_READ, onNegotiationRead);
  };
}
