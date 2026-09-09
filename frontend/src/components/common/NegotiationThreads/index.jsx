import React, { useEffect, useMemo, useRef, useState } from "react";
import { useSelector } from "react-redux";
import {
  Avatar,
  Badge,
  Button,
  Dropdown,
  Empty,
  Flex,
  Input,
  Spin,
  Tag,
  Typography,
} from "antd";
import {
  CheckOutlined,
  CloseOutlined,
  MessageOutlined,
  SendOutlined,
  StopOutlined,
  TagOutlined,
} from "@ant-design/icons";
import dayjs from "dayjs";
import { useDebouncedCallback } from "use-debounce";
import StatusBadge from "@components/common/StatusBadge";
import { formatDateTime } from "@utils/buyer/format";
import {
  formatNegotiationThreadLabel,
  getMessageAuthor,
  getThreadMessages,
  mapNegotiationThreads,
  mergeThreadMessages,
  resolveNegotiationMaxThreads,
} from "@utils/negotiation";
import { BRAND } from "@constants/buyer";
import useSocket from "@contexts/SocketProvider";
import { getSocketInstance } from "@services/socket/socketClient";
import { SOCKET_EVENTS } from "@contracts/socket";

const { Text } = Typography;

function normalizeSocketMessage(message) {
  if (!message) return null;
  return {
    id: message.id,
    messageText: message.messageText,
    authorType: message.authorType,
    authorUserId: message.authorUserId,
    sentAt: message.createdAt ?? message.sentAt,
  };
}

function shortListDate(value) {
  if (!value) return "";
  return dayjs(value).format("MM/DD/YYYY");
}

function messageDividerLabel(value) {
  if (!value) return "";
  return dayjs(value).format("MMM D, h:mm A");
}

function getThreadTitle(thread, role) {
  if (role === "vendor") {
    return thread.rfqTitle || thread.rfqCode || "Negotiation";
  }
  return thread.vendorName ?? "Vendor";
}

function threadMaxThreads(thread, fallbackMax = 1) {
  if (
    thread?.rfq &&
    (thread.rfq.isMultiRoundNegotiation != null ||
      thread.rfq.negotiationMaxRounds != null ||
      thread.rfq.allowNegotiations != null)
  ) {
    return resolveNegotiationMaxThreads(thread.rfq);
  }
  return fallbackMax;
}

function getThreadSubtitle(thread, role, maxThreads = 1) {
  const cap = threadMaxThreads(thread, maxThreads);
  const threadLabel = formatNegotiationThreadLabel(
    thread.roundNumber ?? 1,
    cap,
  );
  if (role === "vendor") {
    return `${thread.rfqCode ?? "RFQ"} · ${threadLabel}`;
  }
  if (cap > 1) {
    return `${thread.rfqCode ?? "RFQ"} · ${threadLabel}`;
  }
  return `${thread.rfqCode ?? "RFQ"} · ${thread.rfqTitle ?? "Negotiation"}`;
}

function getInitials(name) {
  const parts = String(name ?? "N")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "N";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function isOptimisticMessage(message) {
  return String(message?.id ?? "").startsWith("pending-");
}

function messagesEquivalent(left, right) {
  if (!left || !right) return false;
  if (left.id && right.id && left.id === right.id) return true;
  return (
    String(left.messageText ?? "").trim() ===
      String(right.messageText ?? "").trim() &&
    String(left.authorUserId ?? "") === String(right.authorUserId ?? "") &&
    String(left.authorType ?? "").toUpperCase() ===
      String(right.authorType ?? "").toUpperCase()
  );
}

function prunePendingForThread(serverMessages = [], pendingMessages = []) {
  if (!pendingMessages.length) return pendingMessages;

  return pendingMessages.filter((pending) => {
    if (isOptimisticMessage(pending)) {
      return !serverMessages.some((server) =>
        messagesEquivalent(server, pending),
      );
    }
    return !serverMessages.some((server) => server.id === pending.id);
  });
}

function groupMessagesWithDividers(messages) {
  const items = [];
  let lastDay = null;

  for (const message of messages) {
    const dayKey = dayjs(message.sentAt).format("YYYY-MM-DD");
    if (dayKey !== lastDay) {
      items.push({
        type: "divider",
        key: `divider-${dayKey}`,
        label: messageDividerLabel(message.sentAt),
      });
      lastDay = dayKey;
    }
    items.push({ type: "message", key: message.id ?? `${message.sentAt}-${message.messageText}`, message });
  }

  return items;
}

export default function NegotiationThreads({
  threads = [],
  role = "buyer",
  loading = false,
  sending = false,
  closing = false,
  rfqStatus,
  negotiationsEnabled = true,
  maxThreads = 1,
  onSendMessage,
  onCloseThread,
  canCompose: canComposeOverride = false,
  emptyDescription = "No negotiation threads yet",
}) {
  const [selectedId, setSelectedId] = useState(null);
  const [reply, setReply] = useState("");
  const [typingUsers, setTypingUsers] = useState([]);
  const [pendingByThread, setPendingByThread] = useState({});
  const [unreadByThread, setUnreadByThread] = useState({});
  const messagesEndRef = useRef(null);
  const currentUserId = useSelector((state) => state.auth.user?.id);
  const {
    isConnected,
    isReconnecting,
    joinNegotiationRoom,
    leaveNegotiationRoom,
  } = useSocket();

  const mappedThreads = useMemo(
    () => mapNegotiationThreads(threads),
    [threads],
  );

  useEffect(() => {
    if (!mappedThreads.length) {
      setSelectedId(null);
      return;
    }
    if (!mappedThreads.some((thread) => thread.id === selectedId)) {
      setSelectedId(mappedThreads[0].id);
    }
  }, [mappedThreads, selectedId]);

  useEffect(() => {
    setPendingByThread((prev) => {
      if (!Object.keys(prev).length) return prev;
      const next = { ...prev };
      for (const thread of mappedThreads) {
        const serverMessages = getThreadMessages(thread);
        const pending = next[thread.id];
        if (!pending?.length) continue;
        const filtered = prunePendingForThread(serverMessages, pending);
        if (filtered.length) next[thread.id] = filtered;
        else delete next[thread.id];
      }
      return next;
    });
  }, [mappedThreads]);

  const activeThread = useMemo(
    () =>
      mappedThreads.find((thread) => thread.id === selectedId) ??
      mappedThreads[0] ??
      null,
    [mappedThreads, selectedId],
  );

  const biddingOpen =
    (activeThread?.rfq?.status ?? rfqStatus) === "OPEN";
  const negotiationsOn =
    negotiationsEnabled !== false &&
    activeThread?.rfq?.allowNegotiations !== false;
  const canCompose =
    canComposeOverride &&
    Boolean(activeThread) &&
    activeThread.status === "OPEN" &&
    biddingOpen &&
    negotiationsOn;

  useEffect(() => {
    if (!isConnected || !activeThread?.rfqId || !activeThread?.id) {
      return undefined;
    }
    joinNegotiationRoom(activeThread.rfqId, activeThread.id);
    return () => {
      leaveNegotiationRoom(activeThread.rfqId, activeThread.id);
    };
  }, [
    activeThread?.rfqId,
    activeThread?.id,
    isConnected,
    joinNegotiationRoom,
    leaveNegotiationRoom,
  ]);

  const activeMessages = useMemo(() => {
    if (!activeThread) return [];
    return mergeThreadMessages(
      getThreadMessages(activeThread),
      pendingByThread[activeThread.id] ?? [],
    );
  }, [activeThread, pendingByThread]);

  const messageItems = useMemo(
    () => groupMessagesWithDividers(activeMessages),
    [activeMessages],
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [activeMessages.length, selectedId]);

  useEffect(() => {
    if (!selectedId || !activeThread?.rfqId) return;
    setUnreadByThread((prev) => ({ ...prev, [selectedId]: 0 }));
    const socket = getSocketInstance();
    socket?.emit(SOCKET_EVENTS.NEGOTIATION_MARK_READ, {
      rfqId: activeThread.rfqId,
      negotiationId: selectedId,
    });
  }, [selectedId, activeThread?.rfqId]);

  useEffect(() => {
    const socket = getSocketInstance();
    if (!socket) return undefined;

    const onMessage = (payload) => {
      const normalized = normalizeSocketMessage(payload?.message);
      if (!payload?.negotiationId || !normalized) return;

      // Own messages arrive via optimistic UI + refetch; skip to avoid duplicates.
      if (
        normalized.authorUserId &&
        currentUserId &&
        normalized.authorUserId === currentUserId
      ) {
        return;
      }

      setPendingByThread((prev) => {
        const serverMessages = getThreadMessages(
          mappedThreads.find((thread) => thread.id === payload.negotiationId) ??
            {},
        );
        const existing = prev[payload.negotiationId] ?? [];
        if (
          serverMessages.some((message) =>
            messagesEquivalent(message, normalized),
          ) ||
          existing.some((entry) => messagesEquivalent(entry, normalized))
        ) {
          return prev;
        }
        return {
          ...prev,
          [payload.negotiationId]: [...existing, normalized],
        };
      });

      if (
        payload.negotiationId !== selectedId &&
        normalized.authorUserId !== currentUserId
      ) {
        setUnreadByThread((prev) => ({
          ...prev,
          [payload.negotiationId]: (prev[payload.negotiationId] ?? 0) + 1,
        }));
      }
    };

    socket.on(SOCKET_EVENTS.NEGOTIATION_MESSAGE, onMessage);
    return () => {
      socket.off(SOCKET_EVENTS.NEGOTIATION_MESSAGE, onMessage);
    };
  }, [selectedId, currentUserId, mappedThreads]);

  const emitTyping = useDebouncedCallback((isTyping) => {
    const socket = getSocketInstance();
    if (!socket?.connected || !activeThread) return;
    socket.emit(
      isTyping
        ? SOCKET_EVENTS.NEGOTIATION_TYPING_START
        : SOCKET_EVENTS.NEGOTIATION_TYPING_STOP,
      {
        rfqId: activeThread.rfqId,
        negotiationId: activeThread.id,
      },
    );
  }, 300);

  useEffect(() => {
    const socket = getSocketInstance();
    if (!socket || !activeThread) return undefined;

    const onTyping = (payload) => {
      if (payload.negotiationId !== activeThread.id) return;
      setTypingUsers((prev) => {
        if (!payload.isTyping) {
          return prev.filter((entry) => entry.userId !== payload.userId);
        }
        if (prev.some((entry) => entry.userId === payload.userId)) return prev;
        return [
          ...prev,
          { userId: payload.userId, userName: payload.userName },
        ];
      });
    };

    socket.on(SOCKET_EVENTS.NEGOTIATION_TYPING, onTyping);
    return () => {
      socket.off(SOCKET_EVENTS.NEGOTIATION_TYPING, onTyping);
      setTypingUsers([]);
    };
  }, [activeThread]);

  const handleReplyChange = (event) => {
    const value = event.target.value;
    setReply(value);
    if (!isConnected || !activeThread) return;
    if (value.trim()) emitTyping(true);
    else emitTyping(false);
  };

  const handleSend = async () => {
    const text = reply.trim();
    if (!text || !activeThread || !onSendMessage) return;
    emitTyping(false);

    const tempId = `pending-${Date.now()}`;
    const optimistic = {
      id: tempId,
      messageText: text,
      authorType: role === "buyer" ? "BUYER" : "VENDOR",
      authorUserId: currentUserId,
      sentAt: new Date().toISOString(),
    };

    setPendingByThread((prev) => ({
      ...prev,
      [activeThread.id]: [...(prev[activeThread.id] ?? []), optimistic],
    }));
    setReply("");

    try {
      await onSendMessage({
        rfqId: activeThread.rfqId,
        negotiationId: activeThread.id,
        messageText: text,
      });
      const socket = getSocketInstance();
      socket?.emit(SOCKET_EVENTS.NEGOTIATION_MARK_READ, {
        rfqId: activeThread.rfqId,
        negotiationId: activeThread.id,
      });
    } catch {
      setPendingByThread((prev) => ({
        ...prev,
        [activeThread.id]: (prev[activeThread.id] ?? []).filter(
          (message) => message.id !== tempId,
        ),
      }));
    }
  };

  const closeMenuItems =
    role === "buyer" &&
    canCompose &&
    onCloseThread &&
    activeThread?.status === "OPEN"
      ? [
          {
            key: "ACCEPTED",
            label: "Accept — terms agreed",
            icon: <CheckOutlined />,
          },
          {
            key: "REJECTED",
            label: "Reject — vendor declined",
            icon: <CloseOutlined />,
          },
          {
            key: "CLOSED",
            label: "Close — no agreement",
            icon: <StopOutlined />,
          },
        ]
      : [];

  const handleResolveOutcome = ({ key }) => {
    if (!activeThread || !onCloseThread) return;
    onCloseThread({
      rfqId: activeThread.rfqId,
      negotiationId: activeThread.id,
      outcome: key,
    });
  };

  const resolveMenu = {
    items: closeMenuItems,
    onClick: handleResolveOutcome,
  };

  const resolveDropdownProps = {
    menu: resolveMenu,
    trigger: ["click"],
    placement: "bottomRight",
    getPopupContainer: () => document.body,
    disabled: closing || closeMenuItems.length === 0,
  };

  if (loading) {
    return (
      <Flex justify="center" style={{ padding: 48 }}>
        <Spin size="large" />
      </Flex>
    );
  }

  if (!mappedThreads.length) {
    return (
      <div className="negotiation-inbox">
        <Flex align="center" justify="center" style={{ width: "100%", padding: 48 }}>
          <Empty description={emptyDescription} />
        </Flex>
      </div>
    );
  }

  const activeTitle = getThreadTitle(activeThread, role);
  const lastActivity =
    activeMessages[activeMessages.length - 1]?.sentAt ??
    activeThread?.updatedAt;

  return (
    <div className="negotiation-inbox">
      <aside className="negotiation-inbox__sidebar">
        <div className="negotiation-inbox__sidebar-head">
          <h2>All conversations</h2>
          {!isConnected && isReconnecting ? (
            <Text type="secondary">
              Reconnecting…
            </Text>
          ) : null}
        </div>

        <div className="negotiation-inbox__sidebar-list">
          {mappedThreads.map((thread) => {
            const messages = mergeThreadMessages(
              getThreadMessages(thread),
              pendingByThread[thread.id] ?? [],
            );
            const lastMessage = messages[messages.length - 1];
            const isActive = thread.id === activeThread?.id;
            const unread = unreadByThread[thread.id] ?? 0;
            const title = getThreadTitle(thread, role);

            return (
              <div
                key={thread.id}
                className={`negotiation-inbox__thread${isActive ? " is-active" : ""}${unread > 0 ? " is-unread" : ""}`}
                onClick={() => setSelectedId(thread.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    setSelectedId(thread.id);
                  }
                }}
              >
                <Badge count={unread} size="small" offset={[-2, 2]}>
                  <Avatar
                    size={44}
                    style={{
                      background: isActive ? "#0086ff" : "#cbd5e1",
                      color: "#fff",
                      fontWeight: 700,
                    }}
                  >
                    {getInitials(title)}
                  </Avatar>
                </Badge>

                <div className="negotiation-inbox__thread-main">
                  <div className="negotiation-inbox__thread-top">
                    <span className="negotiation-inbox__thread-name">{title}</span>
                    <span className="negotiation-inbox__thread-date">
                      {shortListDate(lastMessage?.sentAt ?? thread.updatedAt)}
                    </span>
                  </div>
                  <div className="negotiation-inbox__thread-preview">
                    <span className="negotiation-inbox__channel-dot">
                      <MessageOutlined />
                    </span>
                    <span className="negotiation-inbox__thread-snippet">
                      {lastMessage?.messageText ?? "No messages yet"}
                    </span>
                  </div>
                  <Text type="secondary" style={{ marginTop: 4, display: "block" }}>
                    {getThreadSubtitle(thread, role, maxThreads)}
                    {thread.vendorRank ? ` · ${thread.vendorRank}` : ""}
                  </Text>
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      <section className="negotiation-inbox__chat">
        {activeThread ? (
          <>
            <header className="negotiation-inbox__chat-head">
              <div className="negotiation-inbox__contact">
                <Avatar
                  size={40}
                  style={{ background: BRAND, color: "#fff", fontWeight: 700 }}
                >
                  {getInitials(activeTitle)}
                </Avatar>
                <div className="negotiation-inbox__contact-meta">
                  <h3>
                    {activeTitle}
                    {activeThread.vendorRank ? (
                      <Tag
                        color={/^L1$/i.test(activeThread.vendorRank) ? "success" : "default"}
                        style={{ marginLeft: 8, verticalAlign: "middle" }}
                      >
                        {activeThread.vendorRank}
                      </Tag>
                    ) : null}
                  </h3>
                  <p>
                    Last activity {formatDateTime(lastActivity)}
                    {typingUsers.length > 0
                      ? ` · ${typingUsers.map((entry) => entry.userName).join(", ")} typing…`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="negotiation-inbox__head-actions">
                <StatusBadge status={activeThread.status} />
                {closeMenuItems.length > 0 ? (
                  <Dropdown {...resolveDropdownProps}>
                    <Button
                      type="primary"
                      icon={<CheckOutlined />}
                      loading={closing}
                      style={{
                        background: "#22c55e",
                        borderColor: "#22c55e",
                      }}
                    >
                      Resolve
                    </Button>
                  </Dropdown>
                ) : null}
              </div>
            </header>

            <div className="negotiation-inbox__tag-row">
              <TagOutlined style={{ marginRight: 6 }} />
              {activeThread.rfqCode}
              {activeThread.rfqTitle ? ` · ${activeThread.rfqTitle}` : ""}
              {" · "}
              {formatNegotiationThreadLabel(
                activeThread.roundNumber ?? 1,
                threadMaxThreads(activeThread, maxThreads),
              )}
            </div>

            <div className="negotiation-inbox__messages">
              <div className="negotiation-inbox__messages-inner">
              {messageItems.length ? (
                messageItems.map((item) => {
                  if (item.type === "divider") {
                    return (
                      <div key={item.key} className="negotiation-inbox__date-divider">
                        {item.label}
                      </div>
                    );
                  }

                  const message = item.message;
                  const authorType = getMessageAuthor(message, role);
                  const isSelf =
                    (role === "buyer" && authorType === "BUYER") ||
                    (role === "vendor" && authorType === "VENDOR");
                  const isPending = message.id?.startsWith("pending-");

                  return (
                    <div
                      key={item.key}
                      className={`negotiation-inbox__message-row${isSelf ? " is-self" : ""}`}
                      style={{ opacity: isPending ? 0.85 : 1 }}
                    >
                      {!isSelf ? (
                        <Avatar size={32} style={{ background: "#94a3b8", flexShrink: 0 }}>
                          {getInitials(
                            authorType === "BUYER" ? "Buyer" : activeTitle,
                          )}
                        </Avatar>
                      ) : null}

                      <div className="negotiation-inbox__message-body">
                        <div className="negotiation-inbox__bubble">
                          {message.messageText}
                        </div>
                        {isSelf ? (
                          <div className="negotiation-inbox__bubble-meta">
                            <span>{dayjs(message.sentAt).format("h:mm A")}</span>
                            {!isPending ? (
                              <CheckOutlined />
                            ) : null}
                          </div>
                        ) : null}
                      </div>

                      {isSelf ? (
                        <Avatar size={32} style={{ background: BRAND, flexShrink: 0 }}>
                          {getInitials("You")}
                        </Avatar>
                      ) : null}
                    </div>
                  );
                })
              ) : (
                <Empty description="No messages in this thread yet" />
              )}
              <div ref={messagesEndRef} />
              </div>
            </div>

            <footer className="negotiation-inbox__composer">
              {canCompose ? (
                <div className="negotiation-inbox__composer-inner">
                  <div className="negotiation-inbox__composer-box">
                    <Input.TextArea
                      value={reply}
                      onChange={handleReplyChange}
                      placeholder={
                        role === "buyer"
                          ? "Reply to live chat"
                          : "Reply to the buyer"
                      }
                      autoSize={{ minRows: 3, maxRows: 6 }}
                      onPressEnter={(event) => {
                        if (!event.shiftKey) {
                          event.preventDefault();
                          handleSend();
                        }
                      }}
                    />
                    <div className="negotiation-inbox__composer-toolbar">
                      <div className="negotiation-inbox__composer-icons">
                        <MessageOutlined />
                      </div>
                      <div className="negotiation-inbox__composer-send">
                        <Tag color="blue" style={{ margin: 0 }}>
                          Negotiation
                        </Tag>
                        <Button
                          type="primary"
                          icon={<SendOutlined />}
                          loading={sending}
                          onClick={handleSend}
                          disabled={!reply.trim()}
                          style={{ background: "#0086ff", borderColor: "#0086ff" }}
                        >
                          Send
                        </Button>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <Text type="secondary">
                  {activeThread.status === "OPEN" && !biddingOpen
                    ? "Bidding is closed. This thread is read-only."
                    : negotiationsOn === false
                      ? "Negotiations are not enabled for this RFQ."
                      : `This thread is ${String(activeThread.status ?? "closed").toLowerCase()}.`}
                  {role === "buyer" &&
                  activeThread.status !== "OPEN" &&
                  biddingOpen &&
                  threadMaxThreads(activeThread, maxThreads) > 1
                    ? " You can start another thread after closing this one if the cap allows."
                    : ""}
                </Text>
              )}
            </footer>
          </>
        ) : (
          <div className="negotiation-inbox__empty-chat">
            <Empty description="Select a conversation" />
          </div>
        )}
      </section>
    </div>
  );
}
