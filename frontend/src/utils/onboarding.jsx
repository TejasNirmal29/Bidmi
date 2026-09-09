import { Tag } from "antd";

const INVITE_STATUS_COLORS = {
  Active: "green",
  Invited: "blue",
  "Pending Invite": "gold",
  Pending: "gold",
  Inactive: "default",
  Blacklisted: "red",
};

export function getInviteStatusLabel(record) {
  if (String(record?.status) === "INACTIVE") return "Inactive";
  if (String(record?.status) === "BLACKLISTED") return "Blacklisted";
  if (record?.inviteStatus) return record.inviteStatus;
  if (record?.lastLoginAt) return "Active";
  if (record?.status === "ACTIVE") return "Active";
  return "Pending Invite";
}

/** True only when the vendor has completed portal activation. */
export function isVendorActive(record) {
  return (
    record?.inviteStatus === "Active" || String(record?.status) === "ACTIVE"
  );
}

export function isVendorInactive(record) {
  return String(record?.status) === "INACTIVE";
}

/** Show Send/Resend Invite for pending (non-active, non-inactive) vendors. */
export function canShowSendInvite(record) {
  if (isVendorInactive(record)) return false;
  if (record?.canSendInvite === false) return false;
  if (record?.canSendInvite === true) return true;
  return !isVendorActive(record);
}

export function canShowReactivate(record) {
  if (record?.canReactivate === true) return true;
  return isVendorInactive(record);
}

export function getSendInviteLabel(record) {
  const status = getInviteStatusLabel(record);
  if (status === "Pending Invite" || status === "Pending") {
    return "Send Invite";
  }
  return "Resend Invite";
}

export function InviteStatusTag({ record, status }) {
  const label = status ?? getInviteStatusLabel(record);
  return (
    <Tag color={INVITE_STATUS_COLORS[label] ?? "default"}>{label}</Tag>
  );
}
