import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import MfaVerifyPage from "@components/Auth/MfaVerifyPage";
import MfaSecurityPanel from "@components/Settings/MfaSecurityPanel";
import AuthPageShell from "@layouts/AuthPageShell";
import { useDispatch } from "react-redux";
import { mfaLoginComplete } from "@redux/features/auth/slice";
import { sanitizeBuyerReturnTo } from "@utils/auth/buyerReturnTo.mjs";

export default function BuyerMfaFlow() {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const state = location.state ?? {};
  const loginBase = state.orgSlug
    ? `/auth/buyer-login/${state.orgSlug}`
    : "/auth/buyer-login";
  const returnTo = sanitizeBuyerReturnTo(state.returnTo) ?? "/buyer/home";
  const loginPath = returnTo === "/buyer/home"
    ? loginBase
    : `${loginBase}?${new URLSearchParams({ returnTo }).toString()}`;

  if (!state.mfaToken) {
    navigate(loginPath, { replace: true });
    return null;
  }

  if (state.mfaSetupRequired) {
    return (
      <AuthPageShell
        title="Set up MFA"
        subtitle="Your organization requires two-factor authentication"
      >
        <MfaSecurityPanel
          setupMode
          mfaToken={state.mfaToken}
          onLoginComplete={(data) => {
            dispatch(mfaLoginComplete(data));
            navigate(returnTo, { replace: true });
          }}
        />
      </AuthPageShell>
    );
  }

  return (
    <MfaVerifyPage
      mfaToken={state.mfaToken}
      user={state.user}
      onCancelPath={loginPath}
      successPath={returnTo}
    />
  );
}
