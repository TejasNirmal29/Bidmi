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
        "The buyer published an RFQ and invited your company. Bidding is already open — you can quote from Bid Detail.",
      youDo: "Read Overview and RFQ documents, then submit a quotation. If Allow Negotiations is Active, you can also start a private thread with the buyer.",
      who: "Vendor",
      available: [
        "All Bids (view)",
        "Bid Detail — Overview, Quotation, RFQ documents, Negotiations",
      ],
      later: ["Ranking & Results", "Purchase orders"],
    },
    {
      key: "OPEN",
      number: 2,
      title: "Bidding open",
      shortTitle: "Open",
      description:
        "This is the single bidding window. Submit (and revise, if allowed) your quotation before the deadline. Each vendor has one quote for the RFQ.",
      youDo:
        "Open the Quotation tab and submit a complete quote before the countdown ends. If the buyer offers a price, Accept to match it or requote a new amount. Leaderboard Active shows L ranks and amounts without other vendors’ names.",
      who: "Vendor",
      available: [
        "Overview, Quotation, RFQ documents, Negotiations tabs",
        "Submit quotation / Accept offer / Requote",
        "Save draft / Save changes",
        "Start or reply to a negotiation",
        "Leaderboard (L + amount, no names, if Active)",
      ],
      later: ["Awarded", "Issued POs"],
    },
    {
      key: "CLOSED",
      number: 3,
      title: "Bidding closed",
      shortTitle: "Closed",
      description:
        "The submission window has ended. The buyer will award a vendor. If they Reopen RFQ, they re-rank existing quotes — you do not submit again.",
      youDo:
        "Watch Bid Detail. Negotiation threads stay readable but cannot be continued.",
      who: "Vendor",
      available: [
        "Bid Detail (waiting)",
        "Your submitted quote (read-only)",
        "Negotiations (read-only history)",
        "Leaderboard (only if the buyer enabled and published it)",
      ],
      later: [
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
      CLOSED: yes,
      AWARDED: yes,
      PO: yes,
      DONE: yes,
    },
    {
      feature: "Submit / revise quote",
      INVITED: yes,
      OPEN: yes,
      CLOSED: no,
      AWARDED: no,
      PO: no,
      DONE: no,
    },
    {
      feature: "Negotiations",
      INVITED: yes,
      OPEN: yes,
      CLOSED: no,
      AWARDED: no,
      PO: no,
      DONE: no,
    },
    {
      feature: "See leaderboard",
      INVITED: no,
      OPEN: later,
      CLOSED: yes,
      AWARDED: yes,
      PO: yes,
      DONE: yes,
    },
    {
      feature: "Awarded list",
      INVITED: no,
      OPEN: no,
      CLOSED: later,
      AWARDED: yes,
      PO: yes,
      DONE: yes,
    },
    {
      feature: "See issued PO",
      INVITED: no,
      OPEN: no,
      CLOSED: no,
      AWARDED: later,
      PO: yes,
      DONE: yes,
    },
    {
      feature: "Acknowledge PO",
      INVITED: no,
      OPEN: no,
      CLOSED: no,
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
          "Open status means you can still quote. Each RFQ has a single bidding window and one deadline. The countdown runs live only while bidding is Open. After the deadline, new quotes are not accepted.",
      },
      {
        title: "Open the bid",
        detail:
          "Click View / the RFQ row. Bid Detail uses tabs: Overview, Quotation, RFQ documents, Negotiations, and Ranking & Results (only if the buyer enabled the leaderboard on that RFQ).",
      },
    ],
  },
  {
    key: "quote",
    title: "Submit a quotation",
    intro:
      "Quote only while the RFQ is open (or when a price revision is requested). Each vendor submits one quotation for the RFQ. Work on the Quotation tab. Complete every required field before submit.",
    steps: [
      {
        title: "Read the RFQ and documents",
        detail:
          "Use Overview for the requirement and RFQ documents for the buyer’s package (BOQ, specifications). Upload your bid files on the Quotation tab, not on RFQ documents.",
      },
      {
        title: "Fill line prices",
        detail:
          "Enter a price and available quantity for every line item (up to the requested quantity). The grand total is calculated from your lines. Incomplete lines block submit.",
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
    ],
    note: "Quote amounts stay sealed from other vendors. Competitor counts stay hidden while bidding is sealed. You will not see competing prices unless the buyer later publishes rankings.",
  },
  {
    key: "reopen",
    title: "If the buyer reopens the RFQ",
    intro:
      "The buyer may Reopen RFQ after award to re-evaluate existing quotes. You are not asked to submit a new quotation.",
    steps: [
      {
        title: "Wait for the updated ranking or award",
        detail:
          "Your submitted quote stays on file and is ranked again. The previous award is cleared. Watch Bid Detail and Ranking & Results for the updated outcome.",
      },
    ],
  },
  {
    key: "negotiation",
    title: "Negotiations",
    intro:
      "Private threads with the buyer while bidding is Open. You or the buyer can start. Other vendors cannot see your thread.",
    steps: [
      {
        title: "Open Negotiations on Bid Detail",
        detail:
          "While the RFQ is Open, use Start negotiation and send an opening message. Home → Negotiations also lists all threads.",
      },
      {
        title: "Reply in the thread",
        detail:
          "Keep price or commercial discussion on the portal. You can send messages only while bidding is still Open.",
      },
      {
        title: "After bidding closes",
        detail:
          "Threads become read-only history. Wait for award or a price-revision request.",
      },
    ],
  },
  {
    key: "ranking",
    title: "Ranking & Results",
    intro:
      "This tab appears only when the buyer enabled the leaderboard on the RFQ. You see your rank, not other vendors’ quotes.",
    steps: [
      {
        title: "Wait until the buyer publishes rankings",
        detail:
          "Until then the tab shows that results are not published. A closed bid is not the same as Not Selected.",
      },
      {
        title: "Read your outcome",
        detail:
          "When published, you see your rank and award status. Awarded means you won. Not Selected means another vendor was awarded. Cancelled means the buyer cancelled the RFQ — it is not a lost evaluation.",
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
      intro="Start on Home. The first tab shows which features unlock at each bid step. The second tab is a how-to for quoting, negotiations, rankings, and purchase orders."
      flow={FLOW}
      sections={SECTIONS}
    />
  );
}
