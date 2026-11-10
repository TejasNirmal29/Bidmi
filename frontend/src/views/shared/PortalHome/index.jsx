import React, { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import AppLayout from "@layouts/index";
import { HomePageShell } from "@layouts/HomePageShell";
import { NAV_CONFIG } from "@components/NavigationConfig";
import useBuyerAuth from "@hooks/buyer/useBuyerAuth";
import { filterBuyerNavItems } from "@utils/auth/roles";
import { BUYER_ROUTES } from "@constants/buyer";
import { VENDOR_ROUTES } from "@constants/vendor";
import { useGetMeQuery } from "@redux/features/auth/authApi";
import { useGetIravyaSubscriptionSummaryQuery } from "@redux/api/iravyaProcurementApi";
import { useGetBillingSubscriptionQuery } from "@redux/api/billingApi";
import { Alert, Button } from "antd";

export default function PortalHome({ role }) {
  const navigate = useNavigate();
  const config = NAV_CONFIG[role];
  const { user, skipQuery, accessToken } = useBuyerAuth();
  const { data: vendorProfile } = useGetMeQuery(undefined, {
    skip: role !== "vendor" || !accessToken,
  });
  const { data: iravyaSummary } = useGetIravyaSubscriptionSummaryQuery(undefined, {
    skip: role !== "buyer" || !accessToken,
  });
  const { data: billingSummary } = useGetBillingSubscriptionQuery(undefined, {
    skip: role !== "buyer" || !accessToken,
  });
  const trialSubscription = billingSummary?.subscription;
  const effectiveUser = role === "vendor"
    ? { ...user, ...vendorProfile }
    : { ...user, hasIravyaProcurementAccess: iravyaSummary?.status === "ACTIVE" };

  const items = useMemo(() => {
    if (!config?.items) return [];
    if (role === "buyer" && !skipQuery) {
      return filterBuyerNavItems(config.items, effectiveUser);
    }
    if (role === "vendor" && effectiveUser?.isIravyaProcurementOnly) {
      return config.items.filter((item) => ["iravya-procurement", "profile"].includes(item.key));
    }
    return config.items;
  }, [config, role, skipQuery, effectiveUser]);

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
      >
        {role === "buyer" && trialSubscription?.trialActive ? (
          <Alert type="success" showIcon style={{ marginBottom: 16 }}
            message={`Your BASIC trial is active${Number.isInteger(trialSubscription.trialDaysRemaining) ? ` — ${trialSubscription.trialDaysRemaining} days remaining` : ""}.`}
            description={<span>Your trial expires {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(trialSubscription.trialEndsAt))}. It will not automatically convert to paid. <Button type="link" onClick={() => navigate(BUYER_ROUTES.billing)}>View plans and billing</Button></span>} />
        ) : null}
        {role === "buyer" && trialSubscription?.paidAccessStatus === "TRIAL_EXPIRED" ? (
          <Alert type="warning" showIcon style={{ marginBottom: 16 }} message="Your free trial has ended" description="Your organization data is retained. Review available plans or contact your administrator to discuss access." />
        ) : null}
      </HomePageShell>
    </AppLayout>
  );
}
