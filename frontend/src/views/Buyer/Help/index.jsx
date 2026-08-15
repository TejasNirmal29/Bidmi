import React from "react";
import HelpGuidelines from "@views/shared/HelpGuidelines";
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
      youDo: "Complete details, then click Publish on Bid Detail.",
      who: "Staff & Admin",
      available: [
        "Create Bid",
        "Edit draft",
        "Invite vendors",
        "Line items & documents",
        "RFQ budget & currency",
        "Publish",
      ],
      later: [
        "Open bidding",
        "View quote amounts",
        "Rankings",
        "Negotiations",
        "Award",
        "Purchase orders",
      ],
    },
    {
      key: "PUBLISHED",
      number: 2,
      title: "Published",
      shortTitle: "Published",
      description:
        "Invited vendors are notified. They can see the RFQ in All Bids but cannot submit a quote until you open bidding.",
      youDo: "Click Open bidding on Bid Detail when you are ready for quotes.",
      who: "Staff & Admin",
      available: [
        "Bid Detail overview",
        "Invited vendor list",
        "Clarifications (answer questions)",
        "Open bidding",
      ],
      later: [
        "Vendor quotations",
        "Close & Evaluate",
        "Rankings",
        "Award",
        "Purchase orders",
      ],
    },
    {
      key: "OPEN",
      number: 3,
      title: "Open — quotes & clarifications",
      shortTitle: "Open",
      description:
        "Vendors submit quotations and may ask clarifications (they can also ask while Published). Quote amounts stay sealed until you close.",
      youDo: "Watch the countdown. When submissions are in, click Close & Evaluate.",
      who: "Staff & Admin",
      available: [
        "Countdown & deadline",
        "Clarifications",
        "Quote received list (amounts hidden)",
        "Close & Evaluate",
      ],
      later: ["Unsealed prices", "Rankings", "Negotiations", "Award", "Purchase orders"],
    },
    {
      key: "EVALUATION",
      number: 4,
      title: "Close & Evaluate",
      shortTitle: "Evaluate",
      description:
        "Quotes unseal. Rank vendors, negotiate if needed, then prepare to award.",
      youDo:
        "Compute and approve rankings, negotiate if required, then Award L1 or another vendor (Admin). If quotes are not competitive, use Reopen Bidding to start a new round.",
      who: "Staff evaluate · Admin awards / reopens",
      available: [
        "Unsealed quotations",
        "Bid rounds & round filter",
        "Evaluation & rankings",
        "Negotiations",
        "Price revision request",
        "Award L1 / Award another vendor",
        "Reopen Bidding (new round)",
      ],
      later: ["Create PO", "Mark Completed", "Reopen RFQ (re-evaluation)"],
    },
    {
      key: "AWARDED",
      number: 5,
      title: "Award",
      shortTitle: "Award",
      description:
        "A winner is selected. The RFQ moves to purchase orders next. Rankings can be published to vendors if the leaderboard was enabled.",
      youDo:
        "Click Create PO (Admin) to draft the order from the winning bid. Saving never notifies the vendor. Submit for approval, then confirm Send to vendor. To collect new quotes instead, Reopen Bidding. To keep existing quotes and clear the award, Reopen RFQ (cancel any active PO first).",
      who: "Admin",
      available: [
        "Evaluation results (read)",
        "Awarded vendor",
        "Bid round history",
        "Create PO (draft)",
        "Reopen Bidding (new round)",
        "Reopen RFQ (re-evaluation)",
      ],
      later: ["Vendor-visible sent PO", "Mark Completed"],
    },
    {
      key: "CONTRACTING",
      number: 6,
      title: "Purchase orders",
      shortTitle: "POs",
      description:
        "Draft POs stay on the buyer side. Complete bill-to / ship-to, vendor GSTIN, expected delivery, and Terms of Purchase, then submit for approval. You can still edit a ready PO until it is sent. After Send to vendor, changes need a revision.",
      youDo:
        "Review the draft, submit for approval, approve, then confirm Send to vendor. Mark Completed only after at least one PO is Issued, Acknowledged, or Delivered.",
      who: "Admin",
      available: [
        "Purchase Orders list",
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
      number: 7,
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
      EVALUATION: no,
      AWARDED: no,
      CONTRACTING: no,
      COMPLETED: no,
    },
    {
      feature: "Publish",
      DRAFT: yes,
      PUBLISHED: no,
      OPEN: no,
      EVALUATION: no,
      AWARDED: no,
      CONTRACTING: no,
      COMPLETED: no,
    },
    {
      feature: "Open bidding",
      DRAFT: later,
      PUBLISHED: yes,
      OPEN: no,
      EVALUATION: no,
      AWARDED: no,
      CONTRACTING: no,
      COMPLETED: no,
    },
    {
      feature: "Clarifications",
      DRAFT: no,
      PUBLISHED: yes,
      OPEN: yes,
      EVALUATION: no,
      AWARDED: no,
      CONTRACTING: no,
      COMPLETED: no,
    },
    {
      feature: "See quote amounts",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      EVALUATION: yes,
      AWARDED: yes,
      CONTRACTING: yes,
      COMPLETED: yes,
    },
    {
      feature: "Rankings & scores",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: later,
      EVALUATION: yes,
      AWARDED: yes,
      CONTRACTING: yes,
      COMPLETED: yes,
    },
    {
      feature: "Negotiations",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: later,
      EVALUATION: yes,
      AWARDED: no,
      CONTRACTING: no,
      COMPLETED: no,
    },
    {
      feature: "Award vendor",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: later,
      EVALUATION: yes,
      AWARDED: no,
      CONTRACTING: no,
      COMPLETED: no,
    },
    {
      feature: "Create PO",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      EVALUATION: later,
      AWARDED: yes,
      CONTRACTING: yes,
      COMPLETED: no,
    },
    {
      feature: "Send PO to vendor",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      EVALUATION: no,
      AWARDED: later,
      CONTRACTING: yes,
      COMPLETED: no,
    },
    {
      feature: "Create PO revision",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      EVALUATION: no,
      AWARDED: no,
      CONTRACTING: yes,
      COMPLETED: no,
    },
    {
      feature: "Mark Completed",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      EVALUATION: no,
      AWARDED: later,
      CONTRACTING: yes,
      COMPLETED: no,
    },
    {
      feature: "Reopen Bidding (new round)",
      DRAFT: later,
      PUBLISHED: no,
      OPEN: no,
      EVALUATION: yes,
      AWARDED: yes,
      CONTRACTING: no,
      COMPLETED: no,
    },
    {
      feature: "Reopen RFQ (re-evaluate)",
      DRAFT: no,
      PUBLISHED: no,
      OPEN: no,
      EVALUATION: no,
      AWARDED: yes,
      CONTRACTING: yes,
      COMPLETED: no,
    },
    {
      feature: "Bid rounds / compare rounds",
      DRAFT: no,
      PUBLISHED: later,
      OPEN: yes,
      EVALUATION: yes,
      AWARDED: yes,
      CONTRACTING: yes,
      COMPLETED: yes,
    },
    {
      feature: "Reports / Audit",
      DRAFT: yes,
      PUBLISHED: yes,
      OPEN: yes,
      EVALUATION: yes,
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
      "Every RFQ follows the same seven steps. Bid Detail always shows the current step and the next action. Complete each step in order.",
    steps: [
      {
        title: "Draft",
        detail:
          "Create the RFQ, add line items, documents, invited vendors, budget, and deadline. Save as draft until you are ready. Vendors cannot see a draft.",
      },
      {
        title: "Publish",
        detail:
          "On Bid Detail, click Publish. Invited vendors are notified by email. The RFQ is still not open for quotes until you open bidding.",
      },
      {
        title: "Open bidding",
        detail:
          "Click Open bidding so vendors can submit quotations. Clarifications can already be asked while the RFQ is Published. The countdown runs only while bidding is Open, using the submission deadline you set. There is no separate bidding-timer field.",
      },
      {
        title: "Close & Evaluate",
        detail:
          "When submissions are in (or the deadline has passed), click Close & Evaluate. Quotes unseal, ranking starts, and you can negotiate if needed.",
      },
      {
        title: "Award",
        detail:
          "From Evaluation Results, use Award L1 to confirm the lowest/best ranked vendor, or Award another vendor and enter a reason. Only admins can award.",
      },
      {
        title: "Create purchase order",
        detail:
          "After award, click Create PO. The draft is created from the awarded vendor’s current-round quotation (or latest submitted quote if needed). Default Terms of Purchase come from Settings → Purchase orders. Complete bill-to / ship-to, expected delivery, and vendor GSTIN. Attach annexures and mark which files go in the vendor pack. Submit for approval, then confirm Send to vendor. Saving never notifies the vendor.",
      },
      {
        title: "Mark Completed",
        detail:
          "When a PO is Issued, Acknowledged, or Delivered, click Mark Completed and confirm. This closes procurement for that RFQ. You cannot complete an RFQ that still has only a draft, pending, or ready (unsent) PO.",
      },
    ],
    note: "Cancelled RFQs leave the live flow and are not treated as a lost evaluation. Admins can Reopen Bidding to start a new quote round (counts toward Max bid rounds), or Reopen RFQ after award to re-evaluate existing quotes without a new round — cancel any active PO first.",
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
          "Set the submission deadline (this is the only countdown vendors see), expected delivery (same calendar day as the deadline is allowed), max bid rounds, quotation revisions, clarifications, sealed/blind bidding, multi-round negotiation, technical scoring, and whether vendors see the Ranking & Results tab.",
      },
      {
        title: "Attach documents",
        detail:
          "Upload buyer documents (BOQ, specifications, and other required types) and define what vendors must upload with their quote.",
      },
      {
        title: "Save draft or publish",
        detail:
          "Save draft to finish later (edit from All Bids while it is still Draft). Publish when the RFQ is ready, then open bidding from Bid Detail.",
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
          "Click the RFQ to see the stepper, countdown, quotations, clarifications, evaluation, negotiations, and purchase orders in tabs.",
      },
      {
        title: "Use the action that matches the step",
        detail:
          "Publish, Open bidding, Close & Evaluate, Award L1, Award another vendor, Reopen Bidding, Reopen RFQ, Create PO / Open PO, or Mark Completed — only the valid action for the current status is shown. Viewers see the bid but cannot answer clarifications, open negotiations, or export.",
      },
      {
        title: "Edit or delete only when allowed",
        detail:
          "Drafts can be edited (admins any draft; staff only their own). Delete is limited to early or cancelled statuses. Awarded and contracting bids are managed with the lifecycle actions, not deleted.",
      },
    ],
  },
  {
    key: "clarifications",
    title: "Clarifications",
    intro:
      "Vendors can ask questions while the RFQ is Published or Open, if you enabled clarifications on Create Bid.",
    steps: [
      {
        title: "Read questions on Bid Detail",
        detail:
          "Open the Clarifications tab. Answer so invited vendors can proceed. Staff and admins can answer; viewers cannot.",
      },
      {
        title: "Keep answers on the portal",
        detail:
          "Do not switch to email. A shared answer may be visible to other invited vendors depending on RFQ settings.",
      },
    ],
  },
  {
    key: "evaluation",
    title: "Evaluation, ranking, and award",
    intro:
      "After Close & Evaluate, work from the Evaluation tab on Bid Detail.",
    steps: [
      {
        title: "Review unsealed quotes",
        detail:
          "Commercial amounts are hidden until Close & Evaluate so comparison is fair. After close, compare line prices and grand totals.",
      },
      {
        title: "Compute and approve rankings",
        detail:
          "Compute rankings from quotes and scores. Approve rankings when the order is correct. Publishing rankings to vendors is optional and only applies if the leaderboard was enabled on the RFQ.",
      },
      {
        title: "Negotiate if needed",
        detail:
          "Open a negotiation thread with a vendor from the Negotiations tab. Keep commercial discussion on the portal, not email.",
      },
      {
        title: "Award L1 or another vendor",
        detail:
          "Award L1 confirms the top-ranked vendor with a simple confirmation. Award another vendor only if L1 is not selected — pick the vendor and give a reason. Hidden when only one vendor remains. The award and later PO use the vendor’s current-round submitted quotation.",
      },
    ],
    note: "Procurement Admin awards, reopens, and sends POs. Staff can create and evaluate but cannot award, reopen, or send POs. Viewers are read-only.",
  },
  {
    key: "reopen",
    title: "Reopen Bidding and bid rounds",
    intro:
      "Round 1 starts when you first Open bidding. Each Reopen Bidding starts a new round. Previous-round quotes stay on file and are read-only.",
    steps: [
      {
        title: "Set Max bid rounds when creating the RFQ",
        detail:
          "On Create Bid → Options, set Max bid rounds (including the first round and every reopen). If the cap is reached, Reopen Bidding is blocked.",
      },
      {
        title: "Reopen Bidding (new round) — Admin",
        detail:
          "On Bid Detail, use Reopen Bidding from Closed, Evaluation, Award Recommendation, or Awarded. Enter a reason, new duration or deadline, and optionally mark BAFO (best and final offer). Vendors are notified to submit a fresh quotation for the new round. Do not use this on a Published RFQ — click Open bidding instead.",
      },
      {
        title: "Work the new round like Open bidding",
        detail:
          "The RFQ returns to open quoting. Close & Evaluate again when the new round is in. Use the Quotations tab round filter to view Round 1 vs Round 2 (and later).",
      },
      {
        title: "Compare rounds",
        detail:
          "Bid rounds on Bid Detail lists each round, status, dates, and reopen reason. When there are two or more rounds, round comparison shows how vendor prices moved.",
      },
      {
        title: "Reopen RFQ (re-evaluation) — Admin",
        detail:
          "After Award or during Purchase orders, Reopen RFQ clears the award and recalculates rankings from existing submissions. It does not start a new bidding round and vendors do not submit new quotes. Cancel or reject any active purchase order first — Reopen RFQ is blocked while a live PO exists.",
      },
    ],
    note: "Reopen Bidding = new round + new quotes. Reopen RFQ = same quotes, award undone, rankings recomputed. Open bidding is only for Published RFQs that have not started quoting yet.",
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
          "On Bid Detail, click Create PO (Admin). Lines and prices come from the awarded vendor’s current-round quotation. Open PO if a draft already exists. The RFQ moves to Purchase orders once the draft is created.",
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
          "Click Add, enter name, email, job title, and permission: Procurement Admin (award, reopen, send POs), Procurement Staff (create and evaluate), or Viewer (read-only — cannot answer clarifications, open negotiation, or export).",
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
  return (
    <HelpGuidelines
      title="Help & Guidelines"
      subtitle="Step-by-step guide to every buyer portal feature"
      backPath={BUYER_ROUTES.home}
      intro="Start on Home. Use the first tab to see which bid features unlock at each step. Use the second tab for how-to steps on every menu item, including purchase orders, bid rounds, and Settings. Help & Guidelines stays on the bottom-left of Home."
      flow={FLOW}
      sections={SECTIONS}
    />
  );
}
