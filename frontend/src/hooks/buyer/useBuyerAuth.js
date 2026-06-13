import { useSelector } from "react-redux";
import Constants from "@constants";
import { canCreateRfq, canManageRfqLifecycle } from "@utils/auth/roles";

export default function useBuyerAuth() {
  const { accessToken, user } = useSelector((state) => state.auth);
  const isAuthed = Boolean(accessToken);
  const isBuyer = user?.role?.toUpperCase?.() === Constants.Role.BUYER;

  return {
    isAuthed,
    isBuyer,
    accessToken,
    user,
    skipQuery: !isAuthed || !isBuyer,
    canCreateRfq: isBuyer && canCreateRfq(user),
    canManageLifecycle: isBuyer && canManageRfqLifecycle(user),
  };
}
