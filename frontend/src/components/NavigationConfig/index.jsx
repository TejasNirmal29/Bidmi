import React from "react";
import {
  PlusCircleOutlined,
  FileTextOutlined,
  TeamOutlined,
  BarChartOutlined,
  SettingOutlined,
  AuditOutlined,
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
        icon: <PlusCircleOutlined />,
        path: "/buyer/create-bid",
        color: "#2563eb",
      },
      {
        key: "all-bids",
        label: "All Bids",
        icon: <FileTextOutlined />,
        path: "/buyer/all-bids",
        color: "#7c3aed",
      },
      {
        key: "vendors",
        label: "Vendors",
        icon: <TeamOutlined />,
        path: "/buyer/vendors",
        color: "#10b981",
      },
      {
        key: "reports",
        label: "Reports",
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
        icon: <FileTextOutlined />,
        path: "/vendor/all-bids",
        color: "#2563eb",
      },
      {
        key: "reports",
        label: "Reports",
        icon: <BarChartOutlined />,
        path: "/vendor/reports",
        color: "#10b981",
      },
      {
        key: "settings",
        label: "Settings",
        icon: <SettingOutlined />,
        path: "/vendor/settings",
        color: "#64748b",
      },
    ],
  },
};