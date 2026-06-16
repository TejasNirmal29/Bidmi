import { useCallback, useState } from "react";
import { useNotifier } from "@components/NotificationProvider";

/**
 * Wraps an async Excel download with loading state and NotificationProvider toasts.
 */
export default function useExcelExport(downloadFn, options = {}) {
  const notify = useNotifier();
  const [exporting, setExporting] = useState(false);
  const {
    successMessage = "Export downloaded",
    successDescription = "Your Excel file has been saved.",
    errorMessage = "Export failed",
  } = options;

  const runExport = useCallback(
    async (...args) => {
      try {
        setExporting(true);
        const filename = await downloadFn(...args);
        notify("success", {
          message: successMessage,
          description: successDescription,
        });
        return filename;
      } catch (err) {
        notify("error", {
          message: errorMessage,
          description: err?.message ?? "Unable to generate export",
        });
        return null;
      } finally {
        setExporting(false);
      }
    },
    [downloadFn, errorMessage, notify, successDescription, successMessage],
  );

  return { runExport, exporting };
}
