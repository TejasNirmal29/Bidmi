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
  const serverList = Array.isArray(serverMessages) ? serverMessages : [];

  for (const message of serverList) {
    if (message?.id) byId.set(message.id, message);
  }

  for (const message of pendingMessages) {
    if (
      serverList.some((server) => {
        if (server?.id && message?.id && server.id === message.id) return true;
        return (
          String(server?.messageText ?? "").trim() ===
            String(message?.messageText ?? "").trim() &&
          String(server?.authorUserId ?? "") ===
            String(message?.authorUserId ?? "") &&
          String(server?.authorType ?? "").toUpperCase() ===
            String(message?.authorType ?? "").toUpperCase()
        );
      })
    ) {
      continue;
    }

    const key =
      message?.id ??
      `${message?.authorUserId ?? ""}-${message?.sentAt}-${message?.messageText}`;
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

/** Max private chat threads allowed per vendor on this RFQ (from API shape). */
export function resolveNegotiationMaxThreads(rfq) {
  if (rfq?.allowNegotiations === false) return 0;
  if (!rfq?.isMultiRoundNegotiation) return 1;
  const cap = Number(rfq?.negotiationMaxRounds);
  return Number.isFinite(cap) && cap >= 2 ? cap : 1;
}

/** Map Create/Edit RFQ form field → API negotiation settings. */
export function mapNegotiationFormToApi(form) {
  if (form.allowNegotiations === false) {
    return {
      allowNegotiations: false,
      isMultiRoundNegotiation: false,
      negotiationMaxRounds: null,
    };
  }
  const maxThreads = Math.min(
    10,
    Math.max(1, Number(form.negotiationMaxThreads ?? 1) || 1),
  );
  if (maxThreads <= 1) {
    return {
      allowNegotiations: true,
      isMultiRoundNegotiation: false,
      negotiationMaxRounds: null,
    };
  }
  return {
    allowNegotiations: true,
    isMultiRoundNegotiation: true,
    negotiationMaxRounds: maxThreads,
  };
}

/** Hydrate form from saved RFQ. */
export function negotiationMaxThreadsFromRfq(rfq) {
  if (rfq?.allowNegotiations === false) return 1;
  if (!rfq?.isMultiRoundNegotiation) return 1;
  const cap = Number(rfq?.negotiationMaxRounds);
  return Number.isFinite(cap) && cap >= 2 ? cap : 1;
}

export function formatNegotiationThreadLabel(threadNumber, maxThreads = 1) {
  const n = Number(threadNumber) || 1;
  if (maxThreads <= 1) return "Private chat";
  return `Thread ${n} of ${maxThreads}`;
}

export function getNegotiationThreadSummary(
  threads = [],
  vendorId,
  maxThreads = 1,
) {
  const vendorThreads = (threads ?? []).filter((t) => t.vendorId === vendorId);
  const usedThreads = vendorThreads.length;
  const openThread = vendorThreads.find(
    (t) => String(t.status ?? "").toUpperCase() === "OPEN",
  );
  const nextThread = usedThreads + 1;
  const cap = Math.max(1, Number(maxThreads) || 1);
  const remaining = Math.max(0, cap - usedThreads);
  const canStart = remaining > 0 && !openThread;

  return {
    usedThreads,
    maxThreads: cap,
    remaining,
    nextThread,
    openThread,
    canStart,
  };
}

/** @deprecated use getNegotiationThreadSummary */
export function getNegotiationRoundSummary(threads, vendorId, maxRounds) {
  const summary = getNegotiationThreadSummary(threads, vendorId, maxRounds);
  return {
    usedRounds: summary.usedThreads,
    maxRounds: summary.maxThreads,
    remaining: summary.remaining,
    nextRound: summary.nextThread,
    openThread: summary.openThread,
    canStart: summary.canStart,
  };
}

export function describeNegotiationThreadCap(summary) {
  if (!summary) return "";
  if (summary.maxThreads <= 1) {
    return summary.usedThreads
      ? "This vendor already has an open or past thread."
      : "One private chat per vendor.";
  }
  if (summary.openThread) {
    return "Close the open thread before starting another.";
  }
  if (!summary.canStart) {
    return `This vendor has used all ${summary.maxThreads} allowed threads.`;
  }
  return `${summary.usedThreads} of ${summary.maxThreads} threads used · next is Thread ${summary.nextThread}.`;
}

/** @deprecated use describeNegotiationThreadCap */
export function describeNegotiationRoundCap(summary) {
  if (!summary) return "";
  return describeNegotiationThreadCap({
    usedThreads: summary.usedRounds,
    maxThreads: summary.maxRounds,
    remaining: summary.remaining,
    nextThread: summary.nextRound,
    openThread: summary.openThread,
    canStart: summary.canStart,
  });
}

/** @deprecated use resolveNegotiationMaxThreads */
export function resolveNegotiationMaxRounds(rfq) {
  return resolveNegotiationMaxThreads(rfq);
}

export function nextRoundNumber(threads, vendorId, maxThreads = 1) {
  return getNegotiationThreadSummary(threads, vendorId, maxThreads).nextThread;
}
