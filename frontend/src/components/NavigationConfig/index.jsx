import React from "react";
import {
  PlusCircleOutlined,
  FileTextOutlined,
  TeamOutlined,
  BarChartOutlined,
  SettingOutlined,
  AuditOutlined,
  UsergroupAddOutlined,
  MessageOutlined,
  TrophyOutlined,
  ShoppingCartOutlined,
  ApartmentOutlined,
} from "@ant-design/icons";

export const NAV_CONFIG = {
  buyer: {
    label: "Buyer Portal",
    accentColor: "#7a003c",
    homePath: "/buyer/home",
    items: [
      {
        key: "create-bid",
        label: "Create Bid",
        desc: "Start a new RFQ",
        icon: <PlusCircleOutlined />,
        path: "/buyer/create-bid",
        color: "#2563eb",
      },
      {
        key: "all-bids",
        label: "All Bids",
        desc: "View and manage RFQs",
        icon: <FileTextOutlined />,
        path: "/buyer/all-bids",
        color: "#7c3aed",
      },
      {
        key: "vendors",
        label: "Vendors",
        icon: <TeamOutlined />,
        path: "/buyer/vendors",
        desc: "Directory & onboarding",
        color: "#10b981",
      },
      {
        key: "teamManagement",
        label: "Team Management",
        icon: <UsergroupAddOutlined />,
        path: "/buyer/team",
        desc: "Internal buyer users",
        color: "#8b5cf6",
      },
      {
        key: "budgetary",
        label: "Budgetary",
        desc: "Department and category budgets",
        icon: <ApartmentOutlined />,
        path: "/buyer/budgets",
        color: "#0f766e",
      },
      {
        key: "purchase-orders",
        label: "Purchase Orders",
        desc: "Track issued POs",
        icon: <ShoppingCartOutlined />,
        path: "/buyer/purchase-orders",
        color: "#0ea5e9",
      },
      {
        key: "reports",
        label: "Reports",
        desc: "Procurement analytics & insights",
        icon: <BarChartOutlined />,
        path: "/buyer/reports",
        color: "#f97316",
      },
      {
        key: "settings",
        label: "Settings",
        icon: <SettingOutlined />,
        path: "/buyer/settings",
        color: "#64748b",
      },
      {
        key: "audit-logs",
        label: "Audit Logs",
        icon: <AuditOutlined />,
        path: "/buyer/audit-logs",
        color: "#64748b",
      },
    ],
  },

  vendor: {
    label: "Vendor Portal",
    accentColor: "#7a003c",
    homePath: "/vendor/home",
    items: [
      {
        key: "all-bids",
        label: "All Bids",
        desc: "View invited RFQs",
        icon: <FileTextOutlined />,
        path: "/vendor/all-bids",
        color: "#2563eb",
      },
      {
        key: "negotiations",
        label: "Negotiations",
        desc: "Private buyer threads",
        icon: <MessageOutlined />,
        path: "/vendor/negotiations",
        color: "#7c3aed",
      },
      {
        key: "awarded",
        label: "Awarded",
        desc: "RFQs won by your company",
        icon: <TrophyOutlined />,
        path: "/vendor/awarded",
        color: "#10b981",
      },
      {
        key: "purchase-orders",
        label: "Purchase Orders",
        desc: "Issued POs for your awards",
        icon: <ShoppingCartOutlined />,
        path: "/vendor/purchase-orders",
        color: "#0ea5e9",
      },
      {
        key: "reports",
        label: "Reports",
        desc: "Bid performance & analytics",
        icon: <BarChartOutlined />,
        path: "/vendor/reports",
        color: "#f97316",
      },
      {
        key: "profile",
        label: "Company Profile",
        desc: "Organization details & documents",
        icon: <SettingOutlined />,
        path: "/vendor/profile",
        color: "#64748b",
      },
    ],
  },
};

/** Shared nav item lookup for consistent icons/labels across pages. */
export function getNavItem(role, key) {
  return NAV_CONFIG[role]?.items?.find((item) => item.key === key) ?? null;
}

export const BUYER_CREATE_BID = getNavItem("buyer", "create-bid");
export const BUYER_ALL_BIDS = getNavItem("buyer", "all-bids");
