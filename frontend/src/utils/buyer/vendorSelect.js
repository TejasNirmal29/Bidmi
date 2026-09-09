import { formatCurrency } from "@utils/buyer/format";

function invitedEntries(invitedVendors = []) {
  return (invitedVendors ?? [])
    .map((entry) => {
      const vendor = entry.vendor ?? {};
      const vendorId = entry.vendorId ?? vendor.id;
      if (!vendorId) return null;
      return { vendorId, vendor };
    })
    .filter(Boolean);
}

function quotedVendors(quotations = []) {
  const byId = new Map();
  for (const quote of quotations ?? []) {
    if (!quote?.vendorId || byId.has(quote.vendorId)) continue;
    byId.set(quote.vendorId, {
      vendorId: quote.vendorId,
      vendor: quote.vendor ?? {},
    });
  }
  return [...byId.values()];
}

function flattenGroups(groups = []) {
  return groups.flatMap((group) => group.options ?? []);
}

export function firstOptionValue(groups = []) {
  return flattenGroups(groups)[0]?.value;
}

function rankedOption(row, currency) {
  const amount = row.quotedAmount;
  const name = row.vendorName ?? row.vendor?.tradingName ?? row.vendorId;
  return {
    value: row.vendorId,
    label: `${name} (${row.rankLabel ?? "—"}${
      amount != null ? ` · ${formatCurrency(amount, currency)}` : ""
    })`,
    searchText: [
      name,
      row.rankLabel,
      row.rankPosition,
      amount,
      Number(amount || 0).toFixed(0),
      row.vendor?.vendorCode,
      row.vendor?.primaryEmail,
      row.vendor?.gstNumber,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

function directoryOption({ vendorId, vendor = {}, extraLabel = "" }) {
  const name = vendor.tradingName ?? vendor.name ?? vendorId;
  const code = vendor.vendorCode;
  return {
    value: vendorId,
    label: `${name}${code ? ` (${code})` : ""}${extraLabel}`,
    searchText: [
      name,
      code,
      vendor.supplyCategories?.join?.(" "),
      ...(Array.isArray(vendor.supplyCategories) ? vendor.supplyCategories : []),
      vendor.category,
      vendor.city,
      vendor.primaryEmail,
      vendor.gstNumber,
      vendor.gstin,
    ]
      .filter(Boolean)
      .join(" "),
  };
}

/**
 * Grouped vendor options for RFQ actions: top ranked first, then other quoted, then invited.
 */
export function buildRfqVendorSelectOptions({
  rankedRows = [],
  invitedVendors = [],
  quotations = [],
  currency = "INR",
  excludeIds = [],
  topCount = 3,
} = {}) {
  const exclude = new Set((excludeIds ?? []).filter(Boolean));
  const ranked = (rankedRows ?? []).filter(
    (row) => row?.vendorId && !exclude.has(row.vendorId),
  );
  const top = ranked.slice(0, topCount);
  const topIds = new Set(top.map((row) => row.vendorId));
  const restRanked = ranked.filter((row) => !topIds.has(row.vendorId));
  const rankedIds = new Set(ranked.map((row) => row.vendorId));

  const groups = [];
  if (top.length) {
    groups.push({
      label: "Top ranked",
      options: top.map((row) => rankedOption(row, currency)),
    });
  }
  if (restRanked.length) {
    groups.push({
      label: "Other quoted",
      options: restRanked.map((row) => rankedOption(row, currency)),
    });
  }

  const usedIds = new Set([...rankedIds, ...exclude]);
  const leftover = [
    ...quotedVendors(quotations),
    ...invitedEntries(invitedVendors),
  ].filter((row) => !usedIds.has(row.vendorId));

  const leftoverUnique = [];
  const seen = new Set();
  for (const row of leftover) {
    if (seen.has(row.vendorId)) continue;
    seen.add(row.vendorId);
    leftoverUnique.push(row);
  }

  if (leftoverUnique.length) {
    groups.push({
      label: top.length ? "Other vendors" : "Vendors",
      options: leftoverUnique.map((row) => directoryOption(row)),
    });
  }

  return groups;
}

export function buildDirectoryVendorOptions(vendors = [], selectedIds = []) {
  const selected = new Set(selectedIds);
  const selectedRows = [];
  const otherRows = [];
  for (const vendor of vendors ?? []) {
    if (!vendor?.id) continue;
    const option = directoryOption({ vendorId: vendor.id, vendor });
    if (selected.has(vendor.id)) selectedRows.push(option);
    else otherRows.push(option);
  }
  const groups = [];
  if (selectedRows.length) {
    groups.push({ label: "Selected", options: selectedRows });
  }
  if (otherRows.length) {
    groups.push({
      label: selectedRows.length ? "All vendors" : "Vendors",
      options: otherRows,
    });
  }
  return groups;
}
