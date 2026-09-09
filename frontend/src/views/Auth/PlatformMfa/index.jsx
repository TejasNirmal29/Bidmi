import React from "react";
import { useLocation, useNavigate } from "react-router-dom";
import MfaVerifyPage from "@components/Auth/MfaVerifyPage";
import MfaSecurityPanel from "@components/Settings/MfaSecurityPanel";
import AuthPageShell from "@layouts/AuthPageShell";
import { useDispatch } from "react-redux";
import { mfaLoginComplete } from "@redux/features/auth/slice";
import Constants from "@constants";

export default function PlatformMfaFlow() {
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const state = location.state ?? {};

  if (!state.mfaToken) {
    navigate("/auth/platform", { replace: true });
    return null;
  }

  if (state.mfaSetupRequired) {
    return (
      <AuthPageShell
        title="Set up platform MFA"
        subtitle="Enable two-factor authentication before accessing tenant organizations."
      >
        <MfaSecurityPanel
          setupMode
          mfaToken={state.mfaToken}
          requiredCopy="Platform operators must enable an authenticator app before accessing tenants."
          onLoginComplete={(data) => {
            dispatch(mfaLoginComplete(data));
            navigate(Constants.Paths.PLATFORM_HOME, { replace: true });
          }}
        />
      </AuthPageShell>
    );
  }

  return (
    <MfaVerifyPage
      mfaToken={state.mfaToken}
      user={state.user}
      onCancelPath="/auth/platform"
      successPath={Constants.Paths.PLATFORM_HOME}
    />
  );
}
