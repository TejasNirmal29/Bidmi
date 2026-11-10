import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import MfaVerifyPage from "@components/Auth/MfaVerifyPage";
import MfaSecurityPanel from "@components/Settings/MfaSecurityPanel";
import AuthPageShell from "@layouts/AuthPageShell";
import { useDispatch } from "react-redux";
import { mfaLoginComplete } from "@redux/features/auth/slice";

export default function VendorMfaFlow() {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const state = location.state ?? {};
  const successPath = "/vendor/home";
  const loginPath = state.orgSlug
    ? `/auth/vendor-login/${state.orgSlug}`
    : "/auth/vendor-login";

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
            navigate(successPath, { replace: true });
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
      successPath={successPath}
    />
  );
}
