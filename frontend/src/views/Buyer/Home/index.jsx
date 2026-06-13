import React, { useMemo } from "react";
import AppLayout from "@layouts/index";
import { HomePageShell } from "@layouts/HomePageShell";
import { NAV_CONFIG } from "@components/NavigationConfig";

export default function BuyerHome() {
  const config = NAV_CONFIG.buyer;

  return (
    <AppLayout>
      <HomePageShell items={config.items} />
    </AppLayout>
  );
}
