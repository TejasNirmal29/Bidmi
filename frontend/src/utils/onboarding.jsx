import { Tag } from "antd";

const INVITE_STATUS_COLORS = {
  Active: "green",
  Invited: "blue",
  "Pending Invite": "gold",
  Pending: "gold",
};

export function getInviteStatusLabel(record) {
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

/** Show Send/Resend Invite for every non-active vendor row. */
export function canShowSendInvite(record) {
  return !isVendorActive(record);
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
