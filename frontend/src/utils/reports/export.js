export function exportRowsToCsv(filename, rows, columns) {
  if (!rows?.length || !columns?.length) return;

  const escape = (value) => {
    const text = value == null ? "" : String(value);
    if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
    return text;
  };

  const header = columns.map((c) => escape(c.title)).join(",");
  const body = rows
    .map((row) => columns.map((c) => escape(row[c.dataIndex])).join(","))
    .join("\n");

  const blob = new Blob([`${header}\n${body}`], {
    type: "text/csv;charset=utf-8;",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
    link.remove();
  }, 1000);
}

export function exportSectionToCsv(filename, rows, columns) {
  exportRowsToCsv(filename, rows ?? [], columns ?? []);
}
