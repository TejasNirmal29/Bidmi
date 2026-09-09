import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { fetchAuthenticatedUpload } from "@utils/documents";

function isLocalObjectUrl(fileUrl) {
  return /^(blob:|data:)/i.test(fileUrl);
}

/**
 * Fetch a protected /uploads file with Bearer auth and expose a blob URL.
 * Revokes the object URL on unmount or when `fileUrl` / token changes.
 * Never puts the JWT in the query string.
 */
export default function useAuthenticatedObjectUrl(fileUrl) {
  const accessToken = useSelector((state) => state.auth?.accessToken);
  const [state, setState] = useState({
    objectUrl: null,
    status: fileUrl ? "loading" : "idle",
    error: null,
  });

  useEffect(() => {
    if (!fileUrl) {
      setState({ objectUrl: null, status: "idle", error: null });
      return undefined;
    }

    if (isLocalObjectUrl(fileUrl)) {
      setState({ objectUrl: fileUrl, status: "ready", error: null });
      return undefined;
    }

    const controller = new AbortController();
    let createdUrl = null;
    setState({ objectUrl: null, status: "loading", error: null });

    (async () => {
      try {
        const result = await fetchAuthenticatedUpload(fileUrl, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) {
          if (result?.objectUrl) URL.revokeObjectURL(result.objectUrl);
          return;
        }
        createdUrl = result?.objectUrl ?? null;
        setState({
          objectUrl: createdUrl,
          status: createdUrl ? "ready" : "error",
          error: createdUrl ? null : "This file is not available.",
        });
      } catch (err) {
        if (controller.signal.aborted || err?.name === "AbortError") return;
        setState({
          objectUrl: null,
          status: "error",
          error: err?.message ?? "Could not load this file.",
        });
      }
    })();

    return () => {
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [fileUrl, accessToken]);

  return state;
}
