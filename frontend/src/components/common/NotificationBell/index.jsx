import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Button, Dropdown, Empty, Flex, Spin, Typography } from "antd";
import { BellOutlined } from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import {
  useLazyListNotificationsQuery,
  useGetUnreadNotificationCountQuery,
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
} from "@redux/features/bid/bidApi";
import { formatDateTime } from "@utils/buyer/format";
import { getSocketInstance } from "@services/socket/socketClient";
import { SOCKET_EVENTS } from "@contracts/socket";
import useSocket from "@contexts/SocketProvider";

const { Text } = Typography;

const BRAND = "#701a40";

export default function NotificationBell({
  enabled = true,
  iconColor = BRAND,
}) {
  const navigate = useNavigate();
  const { isConnected } = useSocket();
  const [open, setOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [liveItems, setLiveItems] = useState([]);
  const [fetchNotifications, { data: listData, isFetching, isUninitialized }] =
    useLazyListNotificationsQuery();
  const [markRead] = useMarkNotificationReadMutation();
  const [markAllRead] = useMarkAllNotificationsReadMutation();
  const { data: unreadData } = useGetUnreadNotificationCountQuery(undefined, {
    skip: !enabled,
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

    const onNew = (payload) => {
      setLiveItems((prev) => {
        const filtered = prev.filter((item) => item.id !== payload.id);
        return [payload, ...filtered].slice(0, 15);
      });
      if (open) {
        fetchNotifications({ limit: 15 }).then((result) => {
          if (result.data) syncFromApi(result.data);
        });
      } else if (!payload.isRead) {
        setUnreadCount((count) => count + 1);
      }
    };

    const onUpdated = (payload) => {
      setLiveItems((prev) =>
        prev.map((item) => (item.id === payload.id ? payload : item)),
      );
      if (open) {
        fetchNotifications({ limit: 15 }).then((result) => {
          if (result.data) syncFromApi(result.data);
        });
      }
    };

    const onDeleted = (payload) => {
      setLiveItems((prev) => prev.filter((item) => item.id !== payload.id));
    };

    const onUnreadCount = (payload) => {
      setUnreadCount(payload.count ?? 0);
    };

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
    if (open && listData) {
      syncFromApi(listData);
    }
  }, [open, listData, syncFromApi]);

  const handleClick = async (item) => {
    setOpen(false);
    if (!item.isRead) {
      try {
        await markRead(item.id).unwrap();
        setUnreadCount((count) => Math.max(0, count - 1));
      } catch {
        // Navigation still proceeds if mark-read fails.
      }
    }
    if (item.actionUrl) {
      navigate(item.actionUrl);
    }
  };

  const menuItems = useMemo(() => {
    if (isFetching || (open && isUninitialized)) {
      return [
        {
          key: "loading",
          label: (
            <Flex justify="center" style={{ padding: 16 }}>
              <Spin size="small" />
            </Flex>
          ),
          disabled: true,
        },
      ];
    }

    if (!notifications.length) {
      return [
        {
          key: "empty",
          label: (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="No notifications yet"
            />
          ),
          disabled: true,
        },
      ];
    }

    return [
      ...notifications.map((item) => ({
        key: item.id,
        label: (
          <Flex vertical gap={2} style={{ maxWidth: 320 }}>
            <Text strong={!item.isRead} style={{ fontSize: 13 }}>
              {item.title}
            </Text>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {item.bodyText}
            </Text>
            <Text type="secondary" style={{ fontSize: 11 }}>
              {formatDateTime(item.createdAt)}
            </Text>
          </Flex>
        ),
        onClick: () => handleClick(item),
      })),
      { type: "divider" },
      {
        key: "mark-all",
        label: "Mark all as read",
        disabled: unreadCount === 0,
        onClick: () =>
          markAllRead()
            .unwrap()
            .then(() => {
              setUnreadCount(0);
              return fetchNotifications({ limit: 15 });
            })
            .then((result) => {
              if (result.data) syncFromApi(result.data);
            }),
      },
    ];
  }, [
    notifications,
    unreadCount,
    markAllRead,
    fetchNotifications,
    syncFromApi,
    isFetching,
    isUninitialized,
    open,
  ]);

  if (!enabled) return null;

  return (
    <Dropdown
      menu={{ items: menuItems }}
      trigger={["click"]}
      placement="bottomRight"
      open={open}
      onOpenChange={handleOpen}
    >
      <Button
        type="text"
        aria-label="Notifications"
        title={isConnected ? "Notifications (live)" : "Notifications (offline)"}
        style={{ color: iconColor }}
        icon={
          <Badge count={unreadCount} size="small" offset={[-2, 2]} showZero={false}>
            <BellOutlined style={{ fontSize: 20, color: iconColor }} />
          </Badge>
        }
      />
    </Dropdown>
  );
}
