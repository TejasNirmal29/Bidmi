import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import AppLayout from "@layouts/index";
import { HomePageShell } from "@layouts/HomePageShell";
import { NAV_CONFIG } from "@components/NavigationConfig";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { filterBuyerNavItems } from "@utils/auth/roles";
import { BUYER_ROUTES } from "@constants/buyer";
import { VENDOR_ROUTES } from "@constants/vendor";

export default function PortalHome({ role }) {
  const navigate = useNavigate();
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
      <HomePageShell
        items={items}
        onItemClick={(item) => {
          navigate(item.path);
        }}
        helpPath={role === "buyer" ? BUYER_ROUTES.help : VENDOR_ROUTES.help}
      />
    </AppLayout>
  );
}
