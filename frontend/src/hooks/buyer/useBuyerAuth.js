import { useSelector } from "react-redux";
import Constants from "@constants";
import { useGetMeQuery } from "@redux/features/auth/authApi";
import {
  canCreateRfq,
  canExport,
  canManageRfqLifecycle,
  canAdminRfqActions,
  canManageVendors as userCanManageVendors,
} from "@utils/auth/roles";

export default function useBuyerAuth() {
  const { accessToken, user } = useSelector((state) => state.auth);
  const isAuthed = Boolean(accessToken);
  const isBuyer = user?.role?.toUpperCase?.() === Constants.Role.BUYER;
  const skipQuery = !isAuthed || !isBuyer;

  const {
    data: profile,
    isLoading,
    isFetching,
    isUninitialized,
    refetch: refreshProfile,
  } = useGetMeQuery(undefined, { skip: skipQuery });

  const effectiveUser = profile
    ? {
        ...user,
        ...profile,
        features: profile.features ?? user?.features ?? null,
        planCode: profile.planCode ?? user?.planCode ?? null,
        organizationId:
          profile.organizationId ?? user?.organizationId ?? null,
        organizationName:
          profile.organizationName ?? user?.organizationName ?? null,
        organizationSlug:
          profile.organizationSlug ?? user?.organizationSlug ?? null,
        companyName: profile.companyName ?? user?.companyName ?? null,
        companyWebsite: profile.companyWebsite ?? user?.companyWebsite ?? null,
      }
    : user;
  const permissionUser =
    effectiveUser?.buyerPermission != null ? effectiveUser : user;
  const hasPermission = Boolean(permissionUser?.buyerPermission);
  const profileLoading =
    !skipQuery && !hasPermission && (isLoading || isFetching || isUninitialized);

  return {
    isAuthed,
    isBuyer,
    accessToken,
    user: effectiveUser,
    skipQuery,
    profileLoading,
    refreshProfile,
    canCreateRfq:
      isBuyer && hasPermission && canCreateRfq(permissionUser),
    canExport: isBuyer && hasPermission && canExport(permissionUser),
    canManageLifecycle:
      isBuyer && hasPermission && canManageRfqLifecycle(permissionUser),
    canAdminRfqActions:
      isBuyer && hasPermission && canAdminRfqActions(permissionUser),
    canManageVendors: isBuyer && userCanManageVendors(permissionUser),
  };
}
