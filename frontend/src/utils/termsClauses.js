/**
 * Parse / serialize numbered terms clauses for RFQ (HTML) and PO (plain text).
 */

const CLAUSE_LINE =
  /^(?:\(?\d+[.)]\s*|[-*•]\s+)(.+)$/;

function stripHtml(html) {
  return String(html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .trim();
}

function decodeEntities(text) {
  return String(text ?? "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .trim();
}

/**
 * @returns {{ title: string, clauses: string[] }}
 */
export function parseTermsDocument(raw) {
  const source = String(raw ?? "").trim();
  if (!source) {
    return { title: "", clauses: [""] };
  }

  if (/<[a-z][\s\S]*>/i.test(source)) {
    const titleMatch = source.match(/<(?:h[1-6]|p|div)[^>]*>\s*<(?:strong|b)[^>]*>([\s\S]*?)<\/(?:strong|b)>/i)
      ?? source.match(/<(?:h[1-6])[^>]*>([\s\S]*?)<\/(?:h[1-6])>/i);
    let title = titleMatch ? decodeEntities(stripHtml(titleMatch[1])) : "";

    const liMatches = [...source.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)];
    if (liMatches.length) {
      const clauses = liMatches
        .map((m) => decodeEntities(stripHtml(m[1])))
        .filter(Boolean);
      if (!title) {
        const beforeList = source.split(/<ol|<ul/i)[0] ?? "";
        const plainTitle = decodeEntities(stripHtml(beforeList)).split("\n")[0]?.trim();
        if (plainTitle && plainTitle.length < 120) title = plainTitle;
      }
      return { title, clauses: clauses.length ? clauses : [""] };
    }

    const paragraphs = source
      .split(/<\/(?:p|div)>/i)
      .map((chunk) => decodeEntities(stripHtml(chunk)))
      .filter(Boolean);
    return splitPlainLines(paragraphs.join("\n"));
  }

  return splitPlainLines(source);
}

function splitPlainLines(text) {
  const lines = String(text)
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) return { title: "", clauses: [""] };

  const clauses = [];
  let title = "";
  let started = false;

  for (const line of lines) {
    const match = line.match(CLAUSE_LINE);
    if (match) {
      started = true;
      clauses.push(match[1].trim());
      continue;
    }
    if (!started && !title && line.length < 120) {
      title = line;
      continue;
    }
    if (started && clauses.length) {
      clauses[clauses.length - 1] = `${clauses[clauses.length - 1]} ${line}`.trim();
    } else if (!title) {
      title = line;
    } else {
      clauses.push(line);
      started = true;
    }
  }

  return {
    title,
    clauses: clauses.length ? clauses : title ? [""] : [""],
  };
}

/** Plain text for PO PDF / settings (matches backend resolvePoTerms style). */
export function serializeTermsPlain({ title, clauses }) {
  const cleanClauses = (clauses ?? [])
    .map((c) => String(c ?? "").trim())
    .filter(Boolean);
  const heading = String(title ?? "").trim() || "Terms of Purchase";
  if (!cleanClauses.length) return "";
  const body = cleanClauses
    .map((clause, index) => `(${index + 1}) ${clause}`)
    .join("\n");
  return `${heading}\n\n${body}`;
}

/** HTML for RFQ terms (sanitizer allows ol/li/p/strong). */
export function serializeTermsHtml({ title, clauses }) {
  const cleanClauses = (clauses ?? [])
    .map((c) => String(c ?? "").trim())
    .filter(Boolean);
  if (!cleanClauses.length) return "";
  const escape = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const heading = String(title ?? "").trim();
  const titleHtml = heading
    ? `<p><strong>${escape(heading)}</strong></p>`
    : "";
  const list = `<ol>${cleanClauses
    .map((c) => `<li>${escape(c)}</li>`)
    .join("")}</ol>`;
  return `${titleHtml}${list}`;
}

export function serializeTerms(doc, format = "plain") {
  return format === "html"
    ? serializeTermsHtml(doc)
    : serializeTermsPlain(doc);
}

export const DEFAULT_PO_CLAUSES = {
  title: "Terms of Purchase",
  clauses: [
    "Pricing is as awarded on this purchase order unless otherwise stated.",
    "GST is applicable as per government regulations.",
    "Delivery is subject to product availability and the agreed ship-to address.",
    "Payment terms are as agreed between the parties.",
    "Warranty and support are as per manufacturer / supplier policy.",
    "Title and risk pass upon delivery to the agreed ship-to address.",
  ],
};

export const DEFAULT_RFQ_CLAUSES = {
  title: "Terms and conditions",
  clauses: [
    "Quotations must be submitted before the stated submission deadline. Late bids may be rejected.",
    "Quoted prices should be firm for the validity period shown on the RFQ unless otherwise agreed in writing.",
    "Vendors must meet all mandatory technical and commercial document requirements listed on this RFQ.",
    "The buyer reserves the right to accept or reject any quotation, in whole or in part, without assigning reasons.",
    "Award does not create a purchase obligation until a purchase order is issued and accepted.",
    "Any negotiation or clarification will be conducted only through the Bidmi portal for this RFQ.",
  ],
};

export function clausesFromDefaultTemplate(kind = "po") {
  return kind === "rfq"
    ? { ...DEFAULT_RFQ_CLAUSES, clauses: [...DEFAULT_RFQ_CLAUSES.clauses] }
    : { ...DEFAULT_PO_CLAUSES, clauses: [...DEFAULT_PO_CLAUSES.clauses] };
}
