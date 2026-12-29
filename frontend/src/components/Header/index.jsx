import React, { memo, useState, useCallback, useMemo } from "react";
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
  Alert,
} from "antd";
import {
  MenuOutlined,
  LogoutOutlined,
  UserOutlined,
  SettingOutlined,
  HomeOutlined,
  CreditCardOutlined,
  QuestionCircleOutlined,
} from "@ant-design/icons";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { NAV_CONFIG } from "@components/NavigationConfig";
import Logo from "@components/Logo";
import {
  getNavRoleFromUser,
  getSelectedNavKey,
  getSettingsPathForUser,
  filterBuyerNavItems,
  filterVendorNavItems,
} from "@utils/auth/roles";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import useVendorAuth from "@hooks/vendor/useVendorAuth";
import NotificationBell from "@components/common/NotificationBell";
import { useGetIravyaSubscriptionSummaryQuery } from "@redux/api/iravyaProcurementApi";
import { useGetBillingSubscriptionQuery } from "@redux/api/billingApi";
import { activeTrialDaysRemaining } from "@components/trialStatus.mjs";
const { Header } = Layout;
const { Text, Title } = Typography;
const { useBreakpoint } = Grid;

const BRAND = "#701a40";
const GOLD = "#f5b041";

const AppHeader = () => {
  const { accessToken, user: storeUser } = useSelector((state) => state.auth);
  const { user: buyerUser, skipQuery: skipBuyerQuery } = useBuyerAuth();
  const { skipQuery: skipVendorQuery } = useVendorAuth();
  const { data: iravyaSummary } = useGetIravyaSubscriptionSummaryQuery(undefined, {
    skip: getNavRoleFromUser(storeUser) !== "buyer" || !accessToken ||
      (storeUser?.billingEnforced && !storeUser?.hasBillingAccess),
  });
  const screens = useBreakpoint();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);

  const isMobile = !screens.md;

  const navRole = getNavRoleFromUser(storeUser);
  const sourceUser = navRole === "buyer" && !skipBuyerQuery ? buyerUser : storeUser;
  const user = navRole === "buyer" ? { ...sourceUser, hasIravyaProcurementAccess: iravyaSummary?.status === "ACTIVE" } : sourceUser;
  const billingOnlyBuyer = navRole === "buyer" && user?.billingEnforced && !user?.hasBillingAccess;
  const { data: billingSubData } = useGetBillingSubscriptionQuery(
    { limit: 1, offset: 0 },
    { skip: navRole !== "buyer" || !accessToken || user?.buyerPermission !== "PROCUREMENT_ADMIN", pollingInterval: 60_000 },
  );
  const activeTrialSub = billingSubData?.subscription;
  const trialDaysLeft = activeTrialDaysRemaining(activeTrialSub);
  const config = NAV_CONFIG[navRole];
  const visibleItems = useMemo(() => {
    if (billingOnlyBuyer) return [
      { key: "billing", label: "Plans & billing", path: "/buyer/billing", icon: <CreditCardOutlined /> },
      { key: "help", label: "Help & support", path: "/buyer/help", icon: <QuestionCircleOutlined /> },
    ];
    if (navRole === "buyer") return filterBuyerNavItems(config?.items ?? [], user);
    if (navRole === "vendor") return filterVendorNavItems(config?.items ?? [], user);
    if (navRole === "platform") return config?.items ?? [];
    return config?.items ?? [];
  }, [navRole, config, user, billingOnlyBuyer]);
  const navItems = [
    { path: billingOnlyBuyer ? "/buyer/billing" : config?.homePath || "/" },
    ...visibleItems,
  ];
  const selectedKey = getSelectedNavKey(location.pathname, navItems);
  const displayName = user?.name ?? "User";
  const onPortalRoute =
    location.pathname.startsWith("/buyer") ||
    location.pathname.startsWith("/vendor");
  const notificationsEnabled =
    Boolean(accessToken) &&
    onPortalRoute &&
    (navRole === "buyer"
      ? !skipBuyerQuery && !billingOnlyBuyer
      : navRole === "vendor"
        ? !skipVendorQuery
        : false);

  const handleLogout = useCallback(() => {
    navigate("/auth/logout");
  }, [navigate]);

  const userDropdown = {
    items: [
      ...(navRole === "buyer" || navRole === "vendor" || navRole === "platform"
        ? [
            {
              key: "settings",
              icon: <SettingOutlined />,
              label: <Link to={billingOnlyBuyer ? "/buyer/help" : getSettingsPathForUser(user)} style={{ color: "inherit" }}>{billingOnlyBuyer ? "Help & support" : "Settings"}</Link>,
            },
            { type: "divider" },
          ]
        : []),
      {
        key: "logout",
        icon: <LogoutOutlined />,
        label: <Link to="/auth/logout" style={{ color: "inherit" }}>Logout</Link>,
        danger: true,
      },
    ],
  };

  return (
    <>
      <Header
        className="app-header"
        style={{
          backgroundColor: "#5c1333",
          borderBottom: "1px solid rgba(255, 255, 255, 0.12)",
          boxShadow: "0 2px 12px rgba(0, 0, 0, 0.25)",
          padding: "0 24px",
        }}
      >
        <Flex
          align="center"
          gap={10}
          style={{ cursor: "pointer" }}
          onClick={() => navigate(billingOnlyBuyer ? "/buyer/billing" : config?.homePath || "/")}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              background: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              lineHeight: 0,
              overflow: "hidden",
              flexShrink: 0,
            }}
          >
            <img
              src="/logo-mark.svg"
              alt="BidMI"
              style={{ width: 30, height: 30, objectFit: "contain", display: "block" }}
            />
          </div>
          <Flex vertical gap={0}>
            <Text
              className="bidmi-header-wordmark"
              strong
              style={{
                color: "#ffffff",
                fontFamily: '"Times New Roman", Times, serif',
                fontSize: isMobile ? 20 : 22,
                fontWeight: 900,
                lineHeight: 1.1,
                letterSpacing: 0.2,
                whiteSpace: "nowrap",
              }}
            >
              Bid MI
            </Text>
          </Flex>
        </Flex>

        <Flex align="center" gap={isMobile ? 10 : 16}>
          {trialDaysLeft != null && (
            <Button
              size="small"
              title={`Trial ends ${new Date(activeTrialSub.trialEndsAt).toLocaleDateString("en-IN")}`}
              onClick={() => navigate("/buyer/billing")}
              style={{
                cursor: "pointer",
                fontWeight: 700,
                borderRadius: 999,
                padding: "2px 12px",
                margin: 0,
                background: "rgba(245, 176, 65, 0.18)",
                borderColor: "rgba(255, 213, 128, 0.7)",
                color: "#fff4d6",
              }}
            >
              {isMobile
                ? `Trial · ${trialDaysLeft}d left`
                : `Basic trial · ${trialDaysLeft} ${trialDaysLeft === 1 ? "day" : "days"} left · Review plans`}
            </Button>
          )}
          {notificationsEnabled && (
            <NotificationBell enabled={notificationsEnabled} iconColor="#ffffff" />
          )}
          {screens.md && (
            <Flex vertical align="flex-end" style={{ marginRight: 8 }}>
              <Text style={{ color: "#ffffff", fontWeight: 700, lineHeight: 1.2 }}>{displayName}</Text>
              {(() => {
                const companyName =
                  navRole === "vendor"
                    ? user?.companyName || user?.vendorName || user?.organizationName
                    : navRole === "platform"
                      ? user?.organizationName || user?.companyName || "Platform"
                      : user?.organizationName || user?.companyName || user?.organization?.name;
                return companyName ? (
                  <Text style={{ color: "rgba(255, 255, 255, 0.75)", fontSize: 12, lineHeight: 1.2 }}>
                    {companyName}
                  </Text>
                ) : null;
              })()}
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
                border: "2px solid rgba(255,255,255,0.35)",
              }}
              icon={!displayName ? <UserOutlined /> : undefined}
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

      {navRole === "buyer" && trialDaysLeft !== null && trialDaysLeft > 0 && trialDaysLeft <= 3 ? (
        <Alert
          type="warning"
          showIcon
          banner
          message={`Your BID MI free trial ends in ${trialDaysLeft} day${trialDaysLeft === 1 ? "" : "s"}.`}
          description="Choose a plan before it ends to keep procurement features available. The trial does not automatically convert to a paid subscription."
          action={(
            <Button size="small" onClick={() => navigate("/buyer/billing#billing-plans-section")}>
              Review plans
            </Button>
          )}
          style={{ borderRadius: 0 }}
        />
      ) : null}

      {useLocation().pathname.endsWith("/home") && (
      <div
        style={{
          position: "fixed",
          right: 18,
          bottom: 14,
          zIndex: 90,
          pointerEvents: "none",
          fontSize: 13,
          fontWeight: 500,
          color: "#ffffff",
        }}
      >
        Powered by <span style={{ color: GOLD, fontWeight: 700 }}>Iravya</span>
      </div>
      )}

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
            ...(billingOnlyBuyer ? [] : [{
              key: config?.homePath || "/",
              icon: <HomeOutlined />,
              label: "Home",
            }]),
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

      <div style={{ height: "var(--header-height)" }} aria-hidden="true" />
    </>
  );
};

export default memo(AppHeader);
