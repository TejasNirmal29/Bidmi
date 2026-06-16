import React, { memo, useState, useCallback } from "react";
import {
  Layout,
  Flex,
  Typography,
  Avatar,
  Button,
  Drawer,
  Dropdown,
  Grid,
  Menu,
} from "antd";
import {
  MenuOutlined,
  LogoutOutlined,
  UserOutlined,
  SettingOutlined,
  HomeOutlined,
} from "@ant-design/icons";
import { useNavigate, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { NAV_CONFIG } from "@components/NavigationConfig";
import Logo from "@components/Logo";
import {
  getNavRoleFromUser,
  getSelectedNavKey,
  getSettingsPathForUser,
  filterBuyerNavItems,
} from "@utils/auth/roles";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import NotificationBell from "@components/common/NotificationBell";
const { Header } = Layout;
const { Text, Title } = Typography;
const { useBreakpoint } = Grid;

// Your specific color palette
const BRAND = "#701a40";
const GOLD = "#f5b041";

const AppHeader = () => {
  const { accessToken, user: storeUser } = useSelector((state) => state.auth);
  const { user: buyerUser, skipQuery: skipBuyerQuery } = useBuyerAuth();
  const { skipQuery: skipVendorQuery } = useVendorAuth();
  const screens = useBreakpoint();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isMobile = !screens.md;
  const headerHeight = isMobile ? 56 : 64;

  const navRole =
    getNavRoleFromUser(storeUser) ??
    (location.pathname.startsWith("/buyer") ? "buyer" : "vendor");
  const user = navRole === "buyer" && !skipBuyerQuery ? buyerUser : storeUser;
  const config = NAV_CONFIG[navRole];
  const visibleItems =
    navRole === "buyer"
      ? filterBuyerNavItems(config?.items ?? [], user)
      : config?.items ?? [];
  const navItems = [
    { path: config?.homePath || "/" },
    ...visibleItems,
  ];
  const selectedKey = getSelectedNavKey(location.pathname, navItems);
  const displayRole = config?.label ?? "Portal";
  const displayName = user?.name ?? "User";
  const onPortalRoute =
    location.pathname.startsWith("/buyer") ||
    location.pathname.startsWith("/vendor");
  const notificationsEnabled =
    Boolean(accessToken) &&
    onPortalRoute &&
    (navRole === "buyer"
      ? !skipBuyerQuery
      : navRole === "vendor"
        ? !skipVendorQuery
        : false);

  const handleLogout = useCallback(() => {
    navigate("/auth/logout");
  }, [navigate]);

  const userDropdown = {
    items: [
      {
        key: "settings",
        icon: <SettingOutlined />,
        label: "Settings",
        onClick: () => navigate(getSettingsPathForUser(user)),
      },
      { type: "divider" },
      {
        key: "logout",
        icon: <LogoutOutlined />,
        label: "Logout",
        danger: true,
        onClick: handleLogout,
      },
    ],
  };

  return (
    <>
      <Header
        className="app-header"
        style={{
          backgroundColor: "#ffffff",
          boxShadow: "0 2px 8px rgba(0, 0, 0, 0.08)",
          padding: "0 24px",
        }}
      >
        <Flex
          align="center"
          gap={isMobile ? 8 : 12}
          style={{ cursor: "pointer" }}
          onClick={() => navigate(config?.homePath || "/")}
        >
          <Logo
            size={isMobile ? "medium" : "large"}
            variant={isMobile ? "icon" : "full"}
          />
        </Flex>

        {/* Right Section */}
        <Flex align="center" gap={isMobile ? 10 : 16}>
          <NotificationBell enabled={notificationsEnabled} iconColor={BRAND} />
          {screens.md && (
            <Flex vertical align="flex-end" style={{ marginRight: 8 }}>
              <Text
                style={{
                  color: BRAND,
                  fontWeight: 600,
                  fontSize: 14,
                  fontFamily: "Times New Roman, serif",
                }}
              >
                {displayName}
              </Text>
            </Flex>
          )}

          <Dropdown menu={userDropdown} placement="bottomRight">
            <Avatar
              size={isMobile ? 34 : 40}
              style={{
                background: GOLD,
                color: BRAND,
                fontWeight: 800,
                cursor: "pointer",
                border: `2px solid ${BRAND}`,
              }}
            >
              {(displayName[0] ?? "U").toUpperCase()}
            </Avatar>
          </Dropdown>

          {!screens.lg && (
            <Button
              type="text"
              icon={
                <MenuOutlined
                  style={{ fontSize: isMobile ? 20 : 22, color: BRAND }}
                />
              }
              onClick={() => setMobileOpen(true)}
            />
          )}
        </Flex>
      </Header>

      {/* Mobile Drawer */}
      <Drawer
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        title={
          <Text strong style={{ color: BRAND }}>
            Navigation
          </Text>
        }
        placement="left"
        size={280}
        styles={{
          header: { borderBottom: `2px solid ${GOLD}` },
          body: { padding: 0 },
        }}
      >
        <div
          style={{
            padding: "24px 16px",
            background: `linear-gradient(to bottom, ${BRAND}10, transparent)`,
          }}
        >
          <Title level={5} style={{ margin: 0 }}>
            {displayName}
          </Title>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {displayRole}
          </Text>
        </div>

        <Menu
          mode="inline"
          selectedKeys={[selectedKey]}
          style={{ border: "none" }}
          onClick={({ key }) => {
            navigate(key);
            setMobileOpen(false);
          }}
          items={[
            {
              key: config?.homePath || "/",
              icon: <HomeOutlined />,
              label: "Dashboard",
            },
            ...(visibleItems.map((item) => ({
              key: item.path,
              icon: item.icon,
              label: item.label,
            })) || []),
          ]}
        />

        <div style={{ padding: "16px", marginTop: "auto" }}>
          <Button
            danger
            block
            type="primary"
            icon={<LogoutOutlined />}
            onClick={handleLogout}
            style={{
              background: BRAND,
              borderColor: BRAND,
              borderRadius: 8,
              height: 42,
            }}
          >
            Logout
          </Button>
        </div>
      </Drawer>

      {/* Top Spacer */}
      <div style={{ height: headerHeight }} />
    </>
  );
};

export default memo(AppHeader);
