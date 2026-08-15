import React from "react";
import HelpGuidelines from "@views/shared/HelpGuidelines";
import { VENDOR_ROUTES } from "@constants/vendor";

const yes = "yes";
const later = "wait";
const no = "no";

const FLOW = {
  alwaysAvailable: [
    "Home",
    "Company Profile",
    "Purchase Orders",
    "Reports",
    "Settings",
    "Help & Guidelines",
  ],
  steps: [
    {
      key: "INVITED",
      number: 1,
      title: "Invitation received",
      shortTitle: "Invited",
      description:
        "The buyer published an RFQ and invited your company. You can open it from All Bids, but quoting is not open yet.",
      youDo: "Read Overview and RFQ documents. Ask clarifications if needed. Wait until status is Open to submit a quote.",
      who: "Vendor",
      available: [
        "All Bids (view)",
        "Bid Detail — Overview, RFQ documents, Clarifications",
      ],
      later: ["Submit quotation", "Ranking & Results", "Negotiations", "Purchase orders"],
    },
    {
      key: "OPEN",
      number: 2,
      title: "Bidding open",
      shortTitle: "Open",
      description:
        "This is the window to submit (and revise, if allowed) your quotation for the current bid round. If the buyer reopened bidding, this is a new round — prior-round quotes are read-only.",
      youDo:
        "Open the Quotation tab and submit a complete quote for the current round with line prices and required documents before the countdown ends. Use Save draft while you work. After submit, use Submit revision for a new official version, or Save changes for quiet edits.",
      who: "Vendor",
      available: [
        "Overview, Quotation, RFQ documents, Clarifications tabs",
        "Submit quotation / Submit revision / Submit revised pricing",
        "Save draft / Save changes",
        "Countdown (live while Open)",
        "Current bid round number",
      ],
      later: ["Leaderboard", "Negotiations", "Awarded", "Issued POs"],
    },
    {
      key: "EVALUATION",
      number: 3,
      title: "Evaluation",
      shortTitle: "Evaluate",
      description:
        "Bidding for this round is closed. The buyer ranks quotes, may negotiate, or may Reopen Bidding to start another round.",
      youDo:
        "Watch Bid Detail. If a new round opens, submit a fresh quotation. Reply on Negotiations or a price-revision alert if the buyer contacts you.",
      who: "Vendor",
      available: [
        "Bid Detail (waiting)",
        "Your previous-round quote (read-only)",
        "Negotiations (if the buyer opens a thread)",
        "Price revision (if requested)",
        "Leaderboard (only if the buyer enabled and published it)",
      ],
      later: [
        "New-round quotation (if buyer reopens bidding)",
        "Awarded list (if you win)",
        "Purchase orders",
      ],
    },
    {
      key: "AWARDED",
      number: 4,
      title: "Award",
      shortTitle: "Award",
      description:
        "If you won, the RFQ appears under Awarded. If the buyer selected someone else, it moves to Past as Not Selected. If the buyer cancelled the RFQ, it shows as Cancelled — that is not a lost evaluation. Draft POs stay hidden.",
      youDo:
        "If you won, wait for the buyer to confirm Send to vendor. The purchase order appears under Purchase Orders only after it is issued.",
      who: "Vendor",
      available: ["Awarded (if won)", "Past bids (if not selected)", "Published ranking if enabled"],
      later: ["Issued purchase order"],
    },
    {
      key: "PO",
      number: 5,
      title: "Purchase order issued",
      shortTitle: "POs",
      description:
        "You only see POs after the buyer confirms Send to vendor (Issued, Acknowledged, or Delivered). Drafts, pending approval, and unsent ready POs stay with the buyer.",
      youDo:
        "Open Purchase Orders, review the issued PO and vendor pack, then click Acknowledge order when you accept it. The buyer marks Delivered later.",
      who: "Vendor",
      available: ["Purchase Orders", "PO detail & documents", "Awarded RFQ"],
      later: [],
    },
    {
      key: "DONE",
      number: 6,
      title: "Completed",
      shortTitle: "Done",
      description: "The buyer closed the RFQ. History remains on All Bids (Past), Awarded, POs, and Reports.",
      youDo: "Use Reports if you need win rate or award history. No further bid actions.",
      who: "Vendor (read)",
      available: ["Past / Awarded (read)", "Issued POs (read)", "Reports"],
      later: [],
    },
  ],
  matrix: [
    {
      feature: "View invited RFQ",
      INVITED: yes,
      OPEN: yes,
      EVALUATION: yes,
      AWARDED: yes,
      PO: yes,
      DONE: yes,
    },
    {
      feature: "Submit / revise quote",
      INVITED: later,
      OPEN: yes,
      EVALUATION: no,
      AWARDED: no,
      PO: no,
      DONE: no,
    },
    {
      feature: "New round after reopen",
      INVITED: later,
      OPEN: yes,
      EVALUATION: later,
      AWARDED: later,
      PO: no,
      DONE: no,
    },
    {
      feature: "Clarifications",
      INVITED: yes,
      OPEN: yes,
      EVALUATION: no,
      AWARDED: no,
      PO: no,
      DONE: no,
    },
    {
      feature: "Negotiations",
      INVITED: no,
      OPEN: later,
      EVALUATION: yes,
      AWARDED: no,
      PO: no,
      DONE: no,
    },
    {
      feature: "See leaderboard",
      INVITED: no,
      OPEN: later,
      EVALUATION: yes,
      AWARDED: yes,
      PO: yes,
      DONE: yes,
    },
    {
      feature: "Awarded list",
      INVITED: no,
      OPEN: no,
      EVALUATION: later,
      AWARDED: yes,
      PO: yes,
      DONE: yes,
    },
    {
      feature: "See issued PO",
      INVITED: no,
      OPEN: no,
      EVALUATION: no,
      AWARDED: later,
      PO: yes,
      DONE: yes,
    },
    {
      feature: "Acknowledge PO",
      INVITED: no,
      OPEN: no,
      EVALUATION: no,
      AWARDED: no,
      PO: yes,
      DONE: no,
    },
  ],
};

const SECTIONS = [
  {
    key: "all-bids",
    title: "All Bids",
    intro:
      "All Bids lists RFQs your company was invited to. You cannot see private RFQs you were not invited to.",
    steps: [
      {
        title: "Open All Bids from Home",
        detail:
          "Use the tabs (All, Awaiting Quote, and Past) to see live invitations versus closed or awarded work. Search by RFQ code or title.",
      },
      {
        title: "Check status and countdown",
        detail:
          "Open status means you can still quote for the current bid round. The list also shows the round number. The countdown runs live only while bidding is Open. After the deadline, new quotes for that round are not accepted unless the buyer reopens a new round.",
      },
      {
        title: "Open the bid",
        detail:
          "Click View / the RFQ row. Bid Detail uses tabs: Overview, Quotation, RFQ documents, Clarifications, and Ranking & Results (only if the buyer enabled the leaderboard on that RFQ).",
      },
    ],
  },
  {
    key: "quote",
    title: "Submit a quotation",
    intro:
      "Quote only while the RFQ is open for the current bid round (or when a price revision is requested). Work on the Quotation tab. Complete every required field before submit.",
    steps: [
      {
        title: "Read the RFQ and documents",
        detail:
          "Use Overview for the requirement and RFQ documents for the buyer’s package (BOQ, specifications). Upload your bid files on the Quotation tab, not on RFQ documents.",
      },
      {
        title: "Fill line prices",
        detail:
          "Enter a price for every line item. The grand total is calculated from your lines. Incomplete lines block submit. Quote the current round only — a Round 1 quote does not carry into Round 2.",
      },
      {
        title: "Add commercial terms and documents",
        detail:
          "Complete warranty, support, payment terms, and upload every document type the buyer marked as required.",
      },
      {
        title: "Save draft while you work",
        detail:
          "Save draft stores an incomplete quote. Autosave also runs while the quotation is still a draft. Drafts are not visible as a submitted bid.",
      },
      {
        title: "Submit quotation or Submit revision",
        detail:
          "The primary button is Submit quotation the first time. After a submitted quote, it becomes Submit revision (or Submit revised pricing if the buyer requested a price revision). That is the official new version the buyer ranks.",
      },
      {
        title: "Save changes after you have submitted",
        detail:
          "Save changes quietly updates the live quote without changing status back to draft. Use Submit revision when you want a clear revised submission. Withdrawn quotes cannot be used for award.",
      },
      {
        title: "If the buyer opens a new round",
        detail:
          "You will be notified that Bid Round 2 (or later) is open. Prior-round quotes stay on file but are read-only. Submit a fresh quotation for the new round before the new deadline. A BAFO round means this is intended as the last pricing round.",
      },
    ],
    note: "Quote amounts stay sealed from other vendors. Competitor counts stay hidden while bidding is sealed. You will not see competing prices unless the buyer later publishes rankings.",
  },
  {
    key: "rounds",
    title: "Bid rounds after reopen",
    intro:
      "The buyer may reopen bidding after evaluation or award. That starts a new round. You must quote again; old rounds are history.",
    steps: [
      {
        title: "Watch for a new-round notification",
        detail:
          "Email and in-app notice say which round opened and that you should submit a new quotation.",
      },
      {
        title: "Open the bid and submit for the current round",
        detail:
          "All Bids and Bid Detail show the current round. Fill lines and documents again for that round. Awaiting Quote can show again even if you quoted in Round 1.",
      },
      {
        title: "If the buyer re-evaluates without a new round",
        detail:
          "Reopen RFQ on the buyer side does not ask you for a new quote. Existing submissions are ranked again. Wait for award or a negotiation message.",
      },
    ],
  },
  {
    key: "clarifications",
    title: "Clarifications",
    intro:
      "Ask questions on the RFQ instead of emailing the buyer. Questions are allowed while the RFQ is Published or Open, if the buyer enabled clarifications.",
    steps: [
      {
        title: "Open the Clarifications tab",
        detail:
          "On Bid Detail, use Clarifications. You can ask before bidding opens (Published) and while it is Open. After close, you can still read answers.",
      },
      {
        title: "Ask a clear question",
        detail:
          "Reference the line item or document. The buyer answers on the same thread so all invited vendors may see the clarification, depending on RFQ settings.",
      },
    ],
  },
  {
    key: "ranking",
    title: "Ranking & Results",
    intro:
      "This tab appears only when the buyer enabled the leaderboard on the RFQ. It is not a public scoreboard of every vendor.",
    steps: [
      {
        title: "Wait until the buyer publishes rankings",
        detail:
          "Until then the tab shows that results are not published. A closed round is not the same as Not Selected.",
      },
      {
        title: "Read your outcome",
        detail:
          "When published, you see your rank and award status. Awarded means you won. Not Selected means another vendor was awarded. Cancelled means the buyer cancelled the RFQ — it is not a lost evaluation.",
      },
    ],
  },
  {
    key: "negotiation",
    title: "Negotiations",
    intro:
      "Private threads with the buyer after evaluation has started. Other vendors cannot see your thread.",
    steps: [
      {
        title: "Open Negotiations from Home or the bid",
        detail:
          "Home → Negotiations lists all threads. You can also open the bid’s negotiation tab.",
      },
      {
        title: "Reply in the thread",
        detail:
          "Read the buyer’s message and reply with price or commercial updates as requested. Keep the discussion on the portal.",
      },
      {
        title: "When the thread is closed",
        detail:
          "A closed thread means that round is finished. Wait for award, a new revision request, or a further message from the buyer.",
      },
    ],
  },
  {
    key: "awarded",
    title: "Awarded",
    intro: "RFQs your company won.",
    steps: [
      {
        title: "Open Awarded from Home",
        detail:
          "The list shows won RFQs, rank (when published), and award value.",
      },
      {
        title: "Open the RFQ for details",
        detail:
          "Confirm award amount and next steps. Rankings appear on Ranking & Results only if the buyer enabled and published the leaderboard.",
      },
    ],
  },
  {
    key: "pos",
    title: "Purchase Orders",
    intro:
      "Only issued purchase orders appear. The buyer’s drafts stay hidden until they confirm Send to vendor. Amounts use the RFQ currency.",
    steps: [
      {
        title: "Open Purchase Orders from Home",
        detail:
          "Each row is an issued PO with code, RFQ, amount, and status (Issued, Acknowledged, Delivered).",
      },
      {
        title: "Open a PO",
        detail:
          "Review lines, Terms of Purchase, the official PDF, and files the buyer marked for the vendor pack.",
      },
      {
        title: "Acknowledge the order",
        detail:
          "Click Acknowledge order when you accept it. Status moves to Acknowledged. The buyer later marks Delivered. If the buyer creates a revision after send, a new issued PO appears — treat that as the current order.",
      },
    ],
  },
  {
    key: "profile",
    title: "Company Profile",
    intro:
      "Buyers invite from this profile. Incomplete or outdated data can block invitations.",
    steps: [
      {
        title: "Open Company Profile from Home",
        detail:
          "Update trading name, contacts, addresses, categories, and banner or logo if used.",
      },
      {
        title: "Keep documents current",
        detail:
          "Upload and renew compliance documents (tax, registrations, and other types the buyer expects). Keep GSTIN accurate — the buyer cannot send a live PO without vendor GSTIN.",
      },
      {
        title: "Save",
        detail:
          "Use Save on the profile so changes apply before the next RFQ invite.",
      },
    ],
  },
  {
    key: "reports",
    title: "Reports",
    intro: "Your company’s bid performance only — not other vendors.",
    steps: [
      {
        title: "Open Reports from Home",
        detail:
          "See invitations, participation, wins, losses, win rate, awarded value, and PO value.",
      },
      {
        title: "Use the tabs",
        detail:
          "Performance (award and ranking history), Spend & POs, and Negotiation.",
      },
      {
        title: "Filter and export",
        detail:
          "Choose a date range, refresh, then export CSV or Excel for internal reporting.",
      },
    ],
  },
  {
    key: "settings",
    title: "Settings",
    intro: "Your user account on the vendor portal (not the company profile).",
    steps: [
      {
        title: "Open Settings from the header menu",
        detail:
          "Change your password and set up MFA if your organisation requires it.",
      },
      {
        title: "Sign out when finished",
        detail:
          "Use Logout in the header so the session does not stay open on a shared computer.",
      },
    ],
  },
];

export default function VendorHelp() {
  return (
    <HelpGuidelines
      title="Help & Guidelines"
      subtitle="Step-by-step guide to every vendor portal feature"
      backPath={VENDOR_ROUTES.home}
      intro="Start on Home. The first tab shows which features unlock at each bid step. The second tab is a how-to for quoting, clarifications, rankings, and purchase orders."
      flow={FLOW}
      sections={SECTIONS}
    />
  );
}
