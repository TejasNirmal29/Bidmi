/**
 * src/hooks/useUpload.js
 *
 * React hook for file uploads with progress tracking.
 *
 * Usage:
 *   const { upload, uploading, progress, error } = useUpload("rfq");
 *   const result = await upload(fileList);
 */

import { useState, useCallback } from "react";
import { uploadFiles } from "@utils/uploadFile";

export default function useUpload(entity = "rfq") {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);

  const upload = useCallback(
    async (files) => {
      setUploading(true);
      setProgress(0);
      setError(null);

      try {
        const result = await uploadFiles(files, entity, (pct) =>
          setProgress(pct),
        );
        return result;
      } catch (err) {
        const msg = err?.messages?.[0] ?? err?.message ?? "Upload failed";
        setError(msg);
        throw err;
      } finally {
        setUploading(false);
      }
    },
    [entity],
  );

  const reset = useCallback(() => {
    setProgress(0);
    setError(null);
  }, []);

  return { upload, uploading, progress, error, reset };
}