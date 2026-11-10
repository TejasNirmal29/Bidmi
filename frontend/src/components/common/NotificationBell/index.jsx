import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Badge,
  Button,
  Divider,
  Drawer,
  Empty,
  Alert,
  Flex,
  List,
  Popover,
  Spin,
  Tag,
  Typography,
} from "antd";
import { BellOutlined, CheckCircleOutlined } from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import {
  useLazyListNotificationsQuery,
  useGetUnreadNotificationCountQuery,
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
} from "@redux/features/bid/bidApi";
import { formatDateTime } from "@utils/buyer/format";
import { resolveNotificationActionUrl } from "@utils/navigation";
import { getSocketInstance } from "@services/socket/socketClient";
import { SOCKET_EVENTS } from "@contracts/socket";
import useSocket from "@contexts/SocketProvider";
import { useNotifier } from "@components/NotificationProvider";

const { Text } = Typography;

const BRAND = "#701a40";

export default function NotificationBell({ enabled = true, iconColor = BRAND }) {
  const navigate = useNavigate();
  const notify = useNotifier();
  const { isConnected } = useSocket();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [liveItems, setLiveItems] = useState([]);
  const [fetchNotifications, { data: listData, isFetching, isUninitialized, isError }] =
    useLazyListNotificationsQuery();
  const [markRead] = useMarkNotificationReadMutation();
  const [markAllRead, { isLoading: markingAll }] = useMarkAllNotificationsReadMutation();
  const { data: unreadData } = useGetUnreadNotificationCountQuery(undefined, {
    skip: !enabled,
    refetchOnMountOrArgChange: false,
    refetchOnFocus: false,
    refetchOnReconnect: false,
  });

  const apiNotifications = listData?.data ?? [];
  const notifications = open ? apiNotifications : liveItems;

  const syncFromApi = useCallback((data) => {
    if (!data) return;
    setUnreadCount(data.unreadCount ?? 0);
    setLiveItems(data.data ?? []);
  }, []);

  useEffect(() => {
    const next = unreadData?.unreadCount ?? unreadData?.count;
    if (next != null) setUnreadCount(next);
  }, [unreadData]);

  const handleOpen = (nextOpen) => {
    setOpen(nextOpen);
    if (nextOpen && enabled) {
      fetchNotifications({ limit: 15 }).then((result) => {
        if (result.data) syncFromApi(result.data);
      });
    }
  };

  useEffect(() => {
    const socket = getSocketInstance();
    if (!socket || !enabled) return undefined;

    const refresh = () => {
      if (open) {
        fetchNotifications({ limit: 15 }).then((result) => {
          if (result.data) syncFromApi(result.data);
        });
      }
    };

    const onNew = (payload) => {
      setLiveItems((prev) => [payload, ...prev.filter((i) => i.id !== payload.id)].slice(0, 15));
      if (open) refresh();
    };

    const onUpdated = (payload) => {
      setLiveItems((prev) => prev.map((i) => (i.id === payload.id ? payload : i)));
      refresh();
    };

    const onDeleted = (payload) => {
      setLiveItems((prev) => prev.filter((i) => i.id !== payload.id));
    };

    const onUnreadCount = (payload) => setUnreadCount(payload.count ?? 0);

    socket.on(SOCKET_EVENTS.NOTIFICATION_NEW, onNew);
    socket.on(SOCKET_EVENTS.NOTIFICATION_UPDATED, onUpdated);
    socket.on(SOCKET_EVENTS.NOTIFICATION_DELETED, onDeleted);
    socket.on(SOCKET_EVENTS.NOTIFICATION_UNREAD_COUNT, onUnreadCount);

    return () => {
      socket.off(SOCKET_EVENTS.NOTIFICATION_NEW, onNew);
      socket.off(SOCKET_EVENTS.NOTIFICATION_UPDATED, onUpdated);
      socket.off(SOCKET_EVENTS.NOTIFICATION_DELETED, onDeleted);
      socket.off(SOCKET_EVENTS.NOTIFICATION_UNREAD_COUNT, onUnreadCount);
    };
  }, [enabled, open, fetchNotifications, syncFromApi]);

  useEffect(() => {
    if (open && listData) syncFromApi(listData);
  }, [open, listData, syncFromApi]);

  const handleClick = useCallback(
    async (item) => {
      setOpen(false);
      if (!item.isRead) {
        try {
          await markRead(item.id).unwrap();
        } catch {
          // Navigation still proceeds if mark-read fails.
        }
      }
      const path = resolveNotificationActionUrl(item.actionUrl);
      if (path) navigate(path);
    },
    [markRead, navigate],
  );

  const handleMarkAllRead = () => {
    markAllRead()
      .unwrap()
      .then(() => {
        setUnreadCount(0);
        setLiveItems((items) => items.map((item) => ({ ...item, isRead: true })));
        return fetchNotifications({ limit: 15 });
      })
      .then((result) => {
        if (result.data) syncFromApi(result.data);
        else if (result.error) throw result.error;
      })
      .catch((error) => {
        notify("error", { message: "Could not mark notifications as read", description: error?.data?.message || error?.error || "Check your connection and try again." });
      });
  };

  const panelBody = useMemo(() => {
    if (isFetching || (open && isUninitialized)) {
      return (
        <Flex justify="center" style={{ padding: 32 }}>
          <Spin size="small" />
        </Flex>
      );
    }

    if (isError) {
      return <Alert type="error" showIcon message="Notifications could not be loaded" description="Close this panel and open it again to retry." style={{ margin: 12 }} />;
    }

    if (!notifications.length) {
      return (
        <Empty
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          description="No notifications yet"
          style={{ padding: "32px 0" }}
        />
      );
    }

    return (
      <List
        dataSource={notifications}
        style={{ maxHeight: 420, overflowY: "auto" }}
        renderItem={(item) => (
          <List.Item
            key={item.id}
            onClick={() => handleClick(item)}
            style={{
              cursor: "pointer",
              padding: "10px 16px",
              background: item.isRead ? "transparent" : "rgba(112,26,64,0.04)",
              borderLeft: item.isRead ? "3px solid transparent" : `3px solid ${BRAND}`,
            }}
          >
            <Flex vertical gap={2} style={{ width: "100%" }}>
              <Flex justify="space-between" align="flex-start" gap={8}>
                <Text strong={!item.isRead}>
                  {item.title}
                </Text>
                {!item.isRead && <Badge color={BRAND} />}
              </Flex>
              <Text type="secondary">
                {item.bodyText}
              </Text>
              <Text type="secondary">
                {formatDateTime(item.createdAt)}
              </Text>
            </Flex>
          </List.Item>
        )}
      />
    );
  }, [notifications, isFetching, isUninitialized, isError, open, handleClick]);

  const header = (
    <Flex align="center" justify="space-between" style={{ padding: "10px 16px" }}>
      <Flex align="center" gap={8}>
        <Text strong>Notifications</Text>
        {unreadCount > 0 && <Tag color={BRAND}>{unreadCount} unread</Tag>}
      </Flex>
      <Button
        type="link"
        size="small"
        icon={<CheckCircleOutlined />}
        disabled={unreadCount === 0}
        loading={markingAll}
        onClick={handleMarkAllRead}
      >
        Mark all read
      </Button>
    </Flex>
  );

  if (!enabled) return null;

  const isMobile = typeof window !== "undefined" && window.innerWidth < 768;

  const bellButton = (
    <Button
      type="text"
      aria-label="Notifications"
      title={isConnected ? "Notifications (live)" : "Notifications (offline)"}
      onClick={isMobile ? () => handleOpen(true) : undefined}
      style={{ color: iconColor }}
      icon={
        <Badge count={unreadCount} size="small" offset={[-2, 2]}>
          <BellOutlined style={{ fontSize: 20, color: iconColor }} />
        </Badge>
      }
    />
  );

  // Mobile: Drawer. Desktop: Popover.
  if (isMobile) {
    return (
      <>
        {bellButton}
        <Drawer
          title={header}
          placement="bottom"
          height="70vh"
          open={open}
          onClose={() => setOpen(false)}
          closeIcon={null}
          styles={{ body: { padding: 0 }, header: { padding: 0, border: "none" } }}
        >
          {panelBody}
        </Drawer>
      </>
    );
  }

  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      arrow={false}
      open={open}
      onOpenChange={handleOpen}
      destroyOnHidden
      styles={{ body: { padding: 0, width: 360 } }}
      content={
        <Flex vertical>
          {header}
          <Divider style={{ margin: 0 }} />
          {panelBody}
        </Flex>
      }
    >
      {bellButton}
    </Popover>
  );
}
