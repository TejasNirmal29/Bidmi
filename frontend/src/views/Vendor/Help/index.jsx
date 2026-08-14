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
      youDo: "Read the requirement and documents. Wait until status is Open to submit a quote.",
      who: "Vendor",
      available: ["All Bids (view)", "Bid Detail overview", "Buyer documents"],
      later: ["Submit quotation", "Clarifications", "Negotiations", "Purchase orders"],
    },
    {
      key: "OPEN",
      number: 2,
      title: "Bidding open",
      shortTitle: "Open",
      description:
        "This is the window to submit (and revise, if allowed) your quotation for the current bid round. If the buyer reopened bidding, this is a new round — prior-round quotes are read-only.",
      youDo: "Submit a complete quote for the current round with line prices and required documents before the countdown ends.",
      who: "Vendor",
      available: [
        "Submit / revise quotation (current round)",
        "Required documents",
        "Clarifications",
        "Countdown",
        "See current round number",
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
        "If you won, the RFQ appears under Awarded. If not, it moves to Past. Draft POs are still hidden.",
      youDo: "If you won, wait for the buyer to issue the purchase order. It will show under Purchase Orders.",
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
        "You only see POs after the buyer issues them. Drafts stay with the buyer.",
      youDo: "Open Purchase Orders, review the issued PO, and follow status (Issued → Acknowledged → Delivered).",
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
      INVITED: later,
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
          "Open status means you can still quote for the current bid round. The list also shows the round number. Watch the countdown. After the deadline, new quotes for that round are not accepted unless the buyer reopens a new round.",
      },
      {
        title: "Open the bid",
        detail:
          "Click View / the RFQ row to read the requirement, line items, buyer documents, and submission rules.",
      },
    ],
  },
  {
    key: "quote",
    title: "Submit a quotation",
    intro:
      "Quote only while the RFQ is open for the current bid round (or when a price revision is requested). Complete every required field before submit.",
    steps: [
      {
        title: "Read the RFQ and documents",
        detail:
          "Download buyer attachments (BOQ, specifications). Note currency, quantities, and any mandatory vendor documents.",
      },
      {
        title: "Fill line prices",
        detail:
          "Enter a price for every line item. The grand total is calculated from your lines. Incomplete lines block submit.",
      },
      {
        title: "Add commercial terms and documents",
        detail:
          "Complete warranty, support, payment terms, and upload every document type the buyer marked as required.",
      },
      {
        title: "Submit",
        detail:
          "Submit the quotation. If the RFQ allows revisions, you can update it while bidding is still open. Withdrawn quotes cannot be used for award.",
      },
      {
        title: "Respond to a price revision if asked",
        detail:
          "If the buyer requests a revision, Bid Detail shows an alert with the reason and respond-by date. Submit the revised prices before that time.",
      },
      {
        title: "If the buyer opens a new round",
        detail:
          "You will be notified that Bid Round 2 (or later) is open. Prior-round quotes stay on file but are read-only. Submit a fresh quotation for the new round before the new deadline. A BAFO round means this is intended as the last pricing round.",
      },
    ],
    note: "Quote amounts stay sealed from other vendors. You will not see competing prices unless the buyer later publishes a leaderboard.",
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
          "All Bids and Bid Detail show the current round. Fill lines and documents again for that round.",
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
    intro: "Ask questions on the RFQ instead of emailing the buyer.",
    steps: [
      {
        title: "Open the bid while it is live",
        detail:
          "Use the clarifications section on Bid Detail if the buyer allowed questions.",
      },
      {
        title: "Ask a clear question",
        detail:
          "Reference the line item or document. The buyer answers on the same thread so all invited vendors may see the clarification, depending on RFQ settings.",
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
          "Confirm award amount and next steps. Rankings appear here and on the bid only if the buyer enabled and published the leaderboard.",
      },
    ],
  },
  {
    key: "pos",
    title: "Purchase Orders",
    intro:
      "Only issued purchase orders appear. The buyer’s draft POs stay hidden until they send the order.",
    steps: [
      {
        title: "Open Purchase Orders from Home",
        detail:
          "Each row is an issued PO with code, RFQ, amount, and status (Issued, Acknowledged, Delivered).",
      },
      {
        title: "Open a PO",
        detail:
          "Review lines and documents. Follow the status the buyer updates as the order progresses.",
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
          "Upload and renew compliance documents (tax, registrations, and other types the buyer expects).",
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
      intro="Start on Home. The first tab shows which features unlock at each bid step. The second tab is a how-to for every menu item."
      flow={FLOW}
      sections={SECTIONS}
    />
  );
}
