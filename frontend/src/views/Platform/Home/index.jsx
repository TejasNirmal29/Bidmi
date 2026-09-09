import { useMemo } from "react";
import { useSelector } from "react-redux";
import AppLayout from "@layouts/index";
import { HomePageShell } from "@layouts/HomePageShell";
import { NAV_CONFIG } from "@components/NavigationConfig";

export default function PlatformHome() {
  const user = useSelector((state) => state.auth.user);
  const items = useMemo(
    () => NAV_CONFIG.platform?.items ?? [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [user?.id],
  );

  return (
    <AppLayout>
      <HomePageShell items={items} />
    </AppLayout>
  );
}
