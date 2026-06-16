import React, { useMemo } from "react";
import AppLayout from "@layouts/index";
import { HomePageShell } from "@layouts/HomePageShell";
import { NAV_CONFIG } from "@components/NavigationConfig";
import ApprovalInbox from "@components/Buyer/ApprovalInbox";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { filterBuyerNavItems } from "@utils/auth/roles";

export default function PortalHome({ role }) {
  const config = NAV_CONFIG[role];
  const { user, skipQuery } = useBuyerAuth();

  const items = useMemo(() => {
    if (!config?.items) return [];
    if (role === "buyer" && !skipQuery) {
      return filterBuyerNavItems(config.items, user);
    }
    return config.items;
  }, [config, role, skipQuery, user]);

  if (!config) {
    return null;
  }

  return (
    <AppLayout>
      {role === "buyer" ? <ApprovalInbox /> : null}
      <HomePageShell items={items} />
    </AppLayout>
  );
}
