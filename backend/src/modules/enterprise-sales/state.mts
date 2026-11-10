export type EnterpriseInquiryStatus = "NEW" | "CONTACTED" | "QUALIFIED" | "CLOSED";

const transitions: Record<EnterpriseInquiryStatus, readonly EnterpriseInquiryStatus[]> = {
  NEW: ["CONTACTED", "QUALIFIED", "CLOSED"],
  CONTACTED: ["QUALIFIED", "CLOSED"],
  QUALIFIED: ["CLOSED"],
  CLOSED: [],
};

export function canTransitionEnterpriseInquiry(
  from: EnterpriseInquiryStatus,
  to: EnterpriseInquiryStatus,
): boolean {
  return transitions[from].includes(to);
}
