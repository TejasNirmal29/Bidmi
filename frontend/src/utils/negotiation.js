export function mapNegotiationThread(thread) {
  if (!thread) return null;
  return {
    ...thread,
    rfqId: thread.rfqId ?? thread.rfq?.id,
    rfqTitle: thread.rfqTitle ?? thread.rfq?.title ?? "RFQ",
    rfqCode: thread.rfqCode ?? thread.rfq?.rfqCode ?? "",
    vendorName:
      thread.vendorName ??
      thread.vendor?.tradingName ??
      thread.vendorId ??
      "Vendor",
  };
}

export function mapNegotiationThreads(threads = []) {
  return (Array.isArray(threads) ? threads : [])
    .map(mapNegotiationThread)
    .filter(Boolean)
    .sort((a, b) => {
      const left = new Date(a.updatedAt ?? a.createdAt ?? 0).getTime();
      const right = new Date(b.updatedAt ?? b.createdAt ?? 0).getTime();
      return right - left;
    });
}

export function mergeThreadMessages(serverMessages = [], pendingMessages = []) {
  const byId = new Map();
  for (const message of serverMessages) {
    if (message?.id) byId.set(message.id, message);
  }
  for (const message of pendingMessages) {
    const key = message?.id ?? `${message?.sentAt}-${message?.messageText}`;
    if (!byId.has(key)) byId.set(key, message);
  }
  return [...byId.values()].sort(
    (left, right) =>
      new Date(left?.sentAt ?? 0).getTime() -
      new Date(right?.sentAt ?? 0).getTime(),
  );
}

export function getThreadMessages(thread) {
  return Array.isArray(thread?.messages)
    ? [...thread.messages].sort(
        (left, right) =>
          new Date(left?.sentAt ?? 0).getTime() -
          new Date(right?.sentAt ?? 0).getTime(),
      )
    : [];
}

export function getMessageAuthor(message, viewerRole = "buyer") {
  const authorType = String(
    message?.authorType ?? message?.from ?? "",
  ).toUpperCase();
  if (authorType === "BUYER" || message?.from === "buyer") return "BUYER";
  if (authorType === "VENDOR" || message?.from === "vendor") return "VENDOR";
  return viewerRole === "buyer" ? "VENDOR" : "BUYER";
}

export function nextRoundNumber(threads, vendorId) {
  const vendorThreads = (threads ?? []).filter((t) => t.vendorId === vendorId);
  if (!vendorThreads.length) return 1;
  return Math.max(...vendorThreads.map((t) => t.roundNumber ?? 1)) + 1;
}
