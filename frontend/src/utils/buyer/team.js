export const BUYER_ROLE_LABELS = {
  PROCUREMENT_ADMIN: "Admin",
  PROCUREMENT_STAFF: "Procurement Officer",
};

export function buyerRoleLabel(value) {
  return BUYER_ROLE_LABELS[value] || value || "—";
}
