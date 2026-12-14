import React from "react";
import { useSelector } from "react-redux";
import HelpGuidelines from "@views/shared/HelpGuidelines";
import HelpSupportPanel from "@components/Settings/HelpSupportPanel";
import AppLayout from "@layouts/index";
import PageShell from "@layouts/PageShell";
import { BUYER_ROUTES } from "@constants/buyer";

const yes = "yes";
const later = "wait";
const no = "no";

const FLOW = {
  alwaysAvailable: [
    "Home",
    "Vendors directory",
    "Budgetary",
    "Purchase Orders (list & file old PO)",
    "Reports",
    "Settings",
    "Help & Guidelines",
  ],
  steps: [
    {
      key: "DRAFT",
      number: 1,
      title: "Draft",
      shortTitle: "Draft",
      description:
        "Build the RFQ on Create Bid or by editing a draft in All Bids. Vendors cannot see it yet.",
      youDo: "Complete details, then click Publish & open bidding on Bid Detail.",
      who: "Staff & Admin",
      available: [
        "Create Bid",
        "Edit draft",
        "Invite vendors",
        "Line items & documents",
        "RFQ budget & currency",
        "Publish & open bidding",
      ],
      later: [
        "View quote amounts",
        "Rankings",
        "Negotiations",
        "Award",
        "Purchase orders",
      ],
    },
    {
      key: "OPEN",
      number: 2,
      title: "Live bid",
      shortTitle: "Live",
      description:
        "There is a single bidding window with one deadline. Each vendor submits one quotation (revisions are allowed only while this window is open, if you enabled them). Offer a price they can Accept or requote. Ranks update live. Negotiate while the countdown runs. With Leaderboard Active, vendors see L ranks and amounts without competitor names.",
      youDo: "Watch the countdown. Quote review, offers, ranks, and negotiations all happen in this window.",
      who: "Staff & Admin",
      available: [
        "Countdown & deadline",
        "Live quotations and ranking",
        "Offer a price / Accept or requote",
        "Override rank (live only)",
        "Negotiations (start or reply)",
      ],
      later: ["Award", "Purchase orders"],
    },
    {
      key: "CLOSED",
      number: 3,
      title: "Award",
      shortTitle: "Award",
      description:
        "The submission deadline has ended. Quotes and ranks are frozen. Award the top vendor (L1), or Reopen RFQ with a new deadline so vendors can quote again.",
      youDo:
        "Award L1 or another vendor (Admin), or Reopen RFQ to set a new submission deadline.",
      who: "Staff review · Admin awards / reopens RFQ",
      available: [
        "Frozen quotations",
        "Evaluation Results (read / award)",
        "Negotiations (read-only history)",
        "Award L1 / Award another vendor",
        "Reopen RFQ (new bidding window)",
      ],
      later: ["Create PO", "Mark Completed", "Reopen RFQ (re-evaluation after award)"],
    },
    {
      key: "CONTRACTING",
      number: 4,
      title: "Purchase orders",
      shortTitle: "POs",
      description:
        "A winner is selected. Draft POs stay on the buyer side. Complete bill-to / ship-to, vendor GSTIN, expected delivery, and Terms of Purchase, then submit for approval. You can still edit a ready PO until it is sent. After Send to vendor, changes need a revision.",
      youDo:
        "Click Create PO (Admin) from the winning bid. Saving never notifies the vendor. Submit for approval, approve, then confirm Send to vendor. Mark Completed only after at least one PO is Issued, Acknowledged, or Delivered.",
      who: "Admin",
      available: [
        "Awarded vendor",
        "Create PO (draft)",
        "Bill-to / ship-to addresses",
        "Review Terms of Purchase",
        "Official PO PDF and vendor pack files",
        "Submit for approval / Approve / Reject",
        "Send to vendor (confirm)",
        "Create revision (after send)",
        "Mark Completed (after sent PO)",
        "Reopen RFQ (after cancelling active PO)",
      ],
      later: [],
    },
    {
      key: "COMPLETED",
      number: 5,
      title: "Completed",
      shortTitle: "Done",
      description:
        "Procurement for this RFQ is closed. History stays on Bid Detail, Reports, and Audit Logs.",
      youDo: "Review or export. No further lifecycle actions.",
      who: "Everyone (read)",
      available: ["Bid Detail (read-only)", "Reports", "Audit Logs"],
      later: [],
    },
  ],
  matrix: [
    {
      feature: "Create / edit RFQ",
      DRAFT: yes,
      PUBLISHED: no,
      OPEN: no,
      CLOSED: no,
      AWARDED: no,
      CONTRACTING: no,
      COMPLETED: no,
    },
    {
      feature: "Publish & open bidding",
      DRAFT: yes,
      PUBLISHED: no,
      OPEN: no,
      CLOSED: no,
      AWARDED: no,
      CONTRACTING: no,
      COMPLETED: no,
    },
    {
      feature: "Negotiations",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: yes,
      CLOSED: no,
      AWARDED: no,
      CONTRACTING: no,
      COMPLETED: no,
    },
    {
      feature: "See quote amounts",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      CLOSED: yes,
      AWARDED: yes,
      CONTRACTING: yes,
      COMPLETED: yes,
    },
    {
      feature: "Rankings",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: later,
      CLOSED: yes,
      AWARDED: yes,
      CONTRACTING: yes,
      COMPLETED: yes,
    },
    {
      feature: "Award vendor",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: later,
      CLOSED: yes,
      AWARDED: no,
      CONTRACTING: no,
      COMPLETED: no,
    },
    {
      feature: "Create PO",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      CLOSED: later,
      AWARDED: yes,
      CONTRACTING: yes,
      COMPLETED: no,
    },
    {
      feature: "Send PO to vendor",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      CLOSED: no,
      AWARDED: later,
      CONTRACTING: yes,
      COMPLETED: no,
    },
    {
      feature: "Create PO revision",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      CLOSED: no,
      AWARDED: no,
      CONTRACTING: yes,
      COMPLETED: no,
    },
    {
      feature: "Mark Completed",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      CLOSED: no,
      AWARDED: later,
      CONTRACTING: yes,
      COMPLETED: no,
    },
    {
      feature: "Reopen RFQ (re-evaluation)",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      CLOSED: no,
      AWARDED: yes,
      CONTRACTING: yes,
      COMPLETED: no,
    },
    {
      feature: "Reports / Audit",
      DRAFT: yes,
      PUBLISHED: yes,
      OPEN: yes,
      CLOSED: yes,
      AWARDED: yes,
      CONTRACTING: yes,
      COMPLETED: yes,
    },
  ],
};

const SECTIONS = [
  {
    key: "lifecycle",
    title: "How a bid moves from start to finish",
    intro:
      "Every RFQ follows the same five steps. Bid Detail always shows the current step and the next action. Complete each step in order.",
    steps: [
      {
        title: "Draft",
        detail:
          "Create the RFQ, add line items, documents, invited vendors, budget, and deadline. Invite the right vendors on the draft, then save. Vendors cannot see a draft.",
      },
      {
        title: "Publish & open bidding",
        detail:
          "On Bid Detail, click Publish & open bidding. Only invited vendors get the invitation email. Before the deadline, invited vendors who have not quoted yet also get a closing-soon reminder (when your plan includes reminders). If Allow Negotiations is Active, both you and each vendor can start a private thread. The countdown uses the submission deadline you set — there is one bidding window per RFQ.",
      },
      {
        title: "Live bid",
        detail:
          "Vendors quote while the countdown runs. Each vendor has one quotation. Offer a price they can Accept or requote. Live ranks update immediately. Override rank only in this window. Negotiate here too. When the deadline ends, bidding closes — then you award.",
      },
      {
        title: "Award",
        detail:
          "After bidding is closed, use Award L1 from Bid Detail or Evaluation Results to confirm the lowest/best ranked vendor, or Award another vendor and enter a reason. Only admins can award. After award, Reopen RFQ (re-evaluation) if you need to re-rank the same quotes.",
      },
      {
        title: "Create purchase order",
        detail:
          "After award, click Create PO. The draft is created from the awarded vendor’s submitted quotation. Default Terms of Purchase come from Settings → Purchase orders. Complete bill-to / ship-to, expected delivery, and vendor GSTIN. Attach annexures and mark which files go in the vendor pack. Submit for approval, then confirm Send to vendor. Saving never notifies the vendor.",
      },
      {
        title: "Mark Completed",
        detail:
          "When a PO is Issued, Acknowledged, or Delivered, click Mark Completed and confirm. This closes procurement for that RFQ. You cannot complete an RFQ that still has only a draft, pending, or ready (unsent) PO.",
      },
    ],
    note: "Cancelled RFQs leave the live flow and are not treated as a lost evaluation. After award, admins can Reopen RFQ to re-evaluate existing quotes — cancel any active PO first. Vendors do not submit new quotes.",
  },
  {
    key: "create",
    title: "Create Bid",
    intro:
      "Use Create Bid to start a new RFQ. The form is a five-step wizard. Staff and admins can create; viewers cannot.",
    steps: [
      {
        title: "Open Create Bid from Home",
        detail:
          "Fill Basic Info: title, requesting department, category, currency, RFQ budget, delivery location, and description. The budget is required and is hidden from vendors.",
      },
      {
        title: "Choose vendors",
        detail:
          "Select private (invited only) or the vendor mode offered. Invite active vendors from the directory. Inactive vendors cannot be invited.",
      },
      {
        title: "Add line items",
        detail:
          "Enter each item name, quantity, and unit of measure. These lines are what vendors price against.",
      },
      {
        title: "Set options",
        detail:
          "Set the submission deadline (this is the only countdown vendors see — one bidding window per RFQ), expected delivery (same calendar day as the deadline is allowed), whether vendors may revise their quote while bidding is open, sealed/blind bidding, Allow Negotiations (Active for both buyer and vendor), whether a technical bid is required, and whether vendors see the Ranking & Results tab. Rankings use quoted amount (L1 is the lowest quote).",
      },
      {
        title: "Attach documents",
        detail:
          "Select each buyer document type, mark Required if you must upload it before publish, then drop the file. Then add only the document types you want vendors to submit with their quote.",
      },
      {
        title: "Save draft or publish",
        detail:
          "Save draft to finish later (edit from All Bids while it is still Draft). When the RFQ is ready, open Bid Detail and click Publish & open bidding. Vendors can quote immediately.",
      },
    ],
  },
  {
    key: "all-bids",
    title: "All Bids",
    intro:
      "All Bids is the list of every RFQ you can access. Open a row to manage that bid end to end.",
    steps: [
      {
        title: "Find the RFQ",
        detail:
          "Use Ongoing for live work and Past for completed or cancelled bids. Search and filters narrow by status, department, or text.",
      },
      {
        title: "Open Bid Detail",
        detail:
          "Click the RFQ to see the stepper, countdown, quotations, evaluation, negotiations, purchase orders, and audit in tabs.",
      },
      {
        title: "Use the action that matches the step",
        detail:
          "Publish & open bidding, Offer a price, Award L1, Award another vendor, Reopen RFQ, Create PO / Open PO, or Mark Completed — only the valid action for the current status is shown. Viewers see the bid but cannot open negotiations or export.",
      },
      {
        title: "Edit or delete only when allowed",
        detail:
          "Drafts can be edited (admins any draft; staff only their own). Delete is limited to early or cancelled statuses. Awarded and contracting bids are managed with the lifecycle actions, not deleted.",
      },
    ],
  },
  {
    key: "negotiations",
    title: "Negotiations",
    intro:
      "Private per-vendor threads while bidding is Open, if Allow Negotiations is Active on the RFQ. Either you or the vendor can start. After the countdown ends, threads are read-only.",
    steps: [
      {
        title: "Open the Negotiations tab on Bid Detail",
        detail:
          "While the RFQ is Open, click Open negotiation, pick the vendor, and send an opening message. Staff and admins can start; viewers cannot.",
      },
      {
        title: "Keep commercial discussion on the portal",
        detail:
          "Each thread is private. When bidding closes, open threads become read-only. Award from Bid Detail. After award, Reopen RFQ if you need to re-rank existing quotes.",
      },
    ],
  },
  {
    key: "evaluation",
    title: "Ranking and award",
    intro:
      "Ranks update live while the bid is open. After the deadline, they freeze so you can award L1. After award, Reopen RFQ (re-evaluation) re-ranks existing quotes without a new bidding window.",
    steps: [
      {
        title: "Watch the live board",
        detail:
          "The Evaluation Results tab shows L ranks as quotes come in. You can offer a price or override a rank only while the bid is live. Vendors with Leaderboard Active see L and amount only — not names.",
      },
      {
        title: "When bidding is closed",
        detail:
          "When the countdown ends, ranks freeze. Award L1. Publishing rankings to vendors is optional if the leaderboard was enabled.",
      },
      {
        title: "Award L1 or another vendor",
        detail:
          "Award L1 confirms the top-ranked vendor with a simple confirmation. Award another vendor only if L1 is not selected — pick the vendor and give a reason. Hidden when only one vendor remains. The award and later PO use the vendor’s submitted quotation.",
      },
    ],
    note: "Procurement Admin awards, reopens RFQ, and sends POs. Staff can create and evaluate but cannot award, reopen RFQ, or send POs. Viewers are read-only.",
  },
  {
    key: "reopen",
    title: "Reopen RFQ (re-evaluation)",
    intro:
      "After Award or during Purchase orders, admins can Reopen RFQ to undo the award and recalculate rankings from existing submissions. It does not open a new bidding window and vendors do not submit new quotes.",
    steps: [
      {
        title: "When to use Reopen RFQ",
        detail:
          "Use this when you need to re-rank the same quotations — for example after correcting evaluation. Each RFQ has a single deadline and one quote per vendor. Reopen RFQ re-evaluates those quotes; it does not add extra bidding time.",
      },
      {
        title: "Reopen RFQ (re-evaluation) — Admin",
        detail:
          "On Bid Detail, click Reopen RFQ after Award or during Purchase orders. Enter a reason. Rankings are recalculated from existing submissions. Cancel or reject any active purchase order first — Reopen RFQ is blocked while a live PO exists.",
      },
    ],
    note: "Reopen RFQ = same quotes, award undone, rankings recomputed. Vendors are not asked for a new quote.",
  },
  {
    key: "purchase-orders",
    title: "Purchase orders",
    intro:
      "POs are never sent automatically. Draft, review, approve, then confirm Send to vendor. The vendor sees the order only after that confirmation.",
    steps: [
      {
        title: "Create a draft from the awarded RFQ",
        detail:
          "On Bid Detail, click Create PO (Admin). Lines and prices come from the awarded vendor’s submitted quotation. Open PO if a draft already exists. The RFQ moves to Purchase orders once the draft is created.",
      },
      {
        title: "Complete the draft before approval",
        detail:
          "Fill bill-to and ship-to, expected delivery, payment terms, and Terms of Purchase. Vendor GSTIN must be on the vendor profile (not the buyer billing GSTIN). Add at least one line. Attach annexures and tick which files go in the vendor pack. Bidmi generates the official PDF from letterhead in Settings.",
      },
      {
        title: "Submit for approval, then send",
        detail:
          "Submit for approval. If Settings require approval (on by default, threshold ₹0), an admin must Approve. If approval is turned off, submit still runs first and auto-approves, then you send. Click Send to vendor and confirm. The vendor is emailed only on that confirm. Status becomes Issued.",
      },
      {
        title: "After send: acknowledge, deliver, or revise",
        detail:
          "The vendor can Acknowledge the order. You mark Delivered when goods or services arrive. To change a sent PO, use Create revision — the original stays on file as the parent. Do not edit a sent PO in place.",
      },
      {
        title: "File an old (legacy) PO",
        detail:
          "From Purchase Orders, click File old PO. Choose the vendor, amount, and upload the original file (document type Original PO). Legacy orders do not need a linked RFQ. The original file is shared with the vendor only after you confirm Send to vendor.",
      },
      {
        title: "What the vendor can see",
        detail:
          "Vendors see only Issued, Acknowledged, and Delivered POs, plus the official PDF and files marked for the vendor pack. Draft, pending approval, and ready (unsent) POs stay hidden.",
      },
    ],
    note: "Spend reports count issued POs, not drafts. Mark Completed needs at least one Issued, Acknowledged, or Delivered PO.",
  },
  {
    key: "vendors",
    title: "Vendors",
    intro:
      "The vendor directory is the source of suppliers you invite to RFQs.",
    steps: [
      {
        title: "Open Vendors from Home",
        detail:
          "The table shows trading name, contacts, status, invite status, and business value.",
      },
      {
        title: "Add a vendor",
        detail:
          "Click Add vendor and complete company, contacts, addresses, and documents. Save. Then send a login invite so they can access the vendor portal.",
      },
      {
        title: "Send or resend the login invite",
        detail:
          "Use Send invite on a row that is not yet active. The vendor receives email with a link to set up access. Only active vendors can quote.",
      },
      {
        title: "View or edit",
        detail:
          "View opens the full profile. Edit updates details and documents. Keep GSTIN and contacts current — a missing vendor GSTIN blocks sending a live PO.",
      },
      {
        title: "Export or remove",
        detail:
          "Export downloads the directory. Remove/deactivate takes away portal access. Deactivated vendors cannot be invited to new RFQs.",
      },
    ],
  },
  {
    key: "team",
    title: "Team Management",
    intro:
      "Admins add internal buyer users. Staff do not see this menu.",
    steps: [
      {
        title: "Open Team Management",
        detail:
          "The list shows each buyer user’s name, email, and permission.",
      },
      {
        title: "Add a team member",
        detail:
          "Click Add, enter name, email, job title, and permission: Procurement Admin (award, reopen RFQ, send POs), Procurement Staff (create and evaluate), or Viewer (read-only — cannot open negotiation or export).",
      },
      {
        title: "They receive access",
        detail:
          "The new user signs in on the buyer login. Change permission later from the member’s edit page if their role changes.",
      },
    ],
  },
  {
    key: "budgetary",
    title: "Budgetary",
    intro:
      "Set department year budgets (and optional months) used for planning. Amounts always show with the currency you choose.",
    steps: [
      {
        title: "Open Budgetary from Home",
        detail:
          "Each row is one department and year, with period (year only or year + 12 months), currency, and total.",
      },
      {
        title: "Add a budget",
        detail:
          "Click Add budget. Select department, year, and currency (INR, USD, EUR, or GBP). Enter the year total for each category of that department. Zero is allowed.",
      },
      {
        title: "Optionally split by month",
        detail:
          "Tick Set monthly budgets. Fill January–December for every category, or use Split year equally. Monthly amounts must add up to the year total.",
      },
      {
        title: "Save, then view or edit",
        detail:
          "Save budget. Open a row to see year and monthly tables with currency symbols. Edit to change amounts or currency. Remove deletes that department year and its months.",
      },
    ],
  },
  {
    key: "reports",
    title: "Reports",
    intro:
      "Procurement Reporting & Analytics is available to Admin, Staff, and Viewer.",
    steps: [
      {
        title: "Open Reports",
        detail:
          "The Executive tab shows RFQ counts, spend, savings, vendors, cycle time, and live counts (closing today, pending evaluation, overdue, and so on).",
      },
      {
        title: "Move through the tabs",
        detail:
          "Use RFQ Reports (including Reopened RFQ Report), Vendor Performance, Savings, Spend, Awards, Negotiation, Team, and Compliance (reopened count) for the matching tables and charts.",
      },
      {
        title: "Filter and export",
        detail:
          "Pick a date range (or Last 30 / 90 days / This year), then Refresh. Export CSV for a summary or Excel for a full workbook. Spend uses issued POs, not drafts.",
      },
    ],
    note: "If RFQs use more than one currency, row amounts keep each RFQ’s currency and totals are marked as mixed.",
  },
  {
    key: "settings",
    title: "Settings",
    intro: "Settings is your account and, for admins, platform lists and purchase-order letterhead.",
    steps: [
      {
        title: "Open Settings from Home or the header menu",
        detail:
          "Review your profile (name, email, permission, last login).",
      },
      {
        title: "Change password",
        detail:
          "Enter current and new password on the password tab. Use a unique password for this portal.",
      },
      {
        title: "Set up MFA",
        detail:
          "Enable multi-factor authentication from the security panel when your organisation requires it.",
      },
      {
        title: "Maintain RFQ lists (admin)",
        detail:
          "Admins can edit departments, categories, currencies, and other dropdown values used when creating RFQs and budgets.",
      },
      {
        title: "Purchase orders (admin)",
        detail:
          "On the Purchase orders tab, upload letterhead and optional footer for the official PDF, set default Terms of Purchase (copied onto new drafts), and choose whether POs need approval. Approval is on by default with threshold ₹0, so every complete PO needs an approve step unless you turn Require approval off.",
      },
    ],
  },
  {
    key: "audit",
    title: "Audit Logs",
    intro: "Admins can trace who did what on RFQs, vendors, awards, and POs.",
    steps: [
      {
        title: "Open Audit Logs from Home",
        detail:
          "Each row is an action with time, user, entity, and description.",
      },
      {
        title: "Filter and export",
        detail:
          "Narrow by date or RFQ, then export if you need a record for compliance.",
      },
    ],
  },
];

export default function BuyerHelp() {
  const user = useSelector((state) => state.auth.user);
  const billingOnly = user?.billingEnforced && !user?.hasBillingAccess;
  if (billingOnly) {
    return (
      <AppLayout>
        <PageShell
          title="Help & support"
          subtitle="Contact BID MI support while your organization restores its subscription."
          backPath="/buyer/billing"
          backLabel="Return to billing"
        >
          <HelpSupportPanel defaultTab="expert" />
        </PageShell>
      </AppLayout>
    );
  }
  return (
    <HelpGuidelines
      title="Help & Guidelines"
      subtitle="Step-by-step guide to every buyer portal feature"
      backPath={BUYER_ROUTES.home}
      intro="Start on Home. Use the first tab to see which bid features unlock at each step. Use the second tab for how-to steps on every menu item, including purchase orders, Reopen RFQ, and Settings. Help & Guidelines stays on the bottom-left of Home."
      flow={FLOW}
      sections={SECTIONS}
    />
  );
}
