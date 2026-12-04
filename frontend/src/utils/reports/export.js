export function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (typeof value === "string" && /^[\s\u0000-\u001f]*[=+@-]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function buildCsvContent(rows, columns) {
  if (!rows?.length || !columns?.length) return "";
  const header = columns.map((column) => csvCell(column.title)).join(",");
  const body = rows
    .map((row) => columns.map((column) => csvCell(row[column.dataIndex])).join(","))
    .join("\n");
  return `${header}\n${body}`;
}

export function exportRowsToCsv(filename, rows, columns) {
  const content = buildCsvContent(rows, columns);
  if (!content) return false;

  const blob = new Blob([content], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 100);
  return true;
}

export function exportSectionToCsv(filename, rows, columns) {
  exportRowsToCsv(filename, rows ?? [], columns ?? []);
}
