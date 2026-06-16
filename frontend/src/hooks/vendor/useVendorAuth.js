import { useSelector } from "react-redux";
import Constants from "@constants";

export default function useVendorAuth() {
  const { accessToken, user } = useSelector((state) => state.auth);
  const isAuthed = Boolean(accessToken);
  const isVendor = user?.role?.toUpperCase?.() === Constants.Role.VENDOR;

  return {
    isAuthed,
    isVendor,
    accessToken,
    user,
    vendorId: user?.vendorId,
    skipQuery: !isAuthed || !isVendor,
  };
}
