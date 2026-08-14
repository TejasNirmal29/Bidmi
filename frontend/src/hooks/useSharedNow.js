import { useEffect, useState } from "react";

/**
 * One interval for the whole app. Countdown cells subscribe/unsubscribe
 * so list pages do not spawn a timer per row.
 */
let sharedNow = Date.now();
const listeners = new Set();
let intervalId = null;

function emit() {
  sharedNow = Date.now();
  listeners.forEach((fn) => fn(sharedNow));
}

function startClock() {
  if (intervalId != null) return;
  intervalId = window.setInterval(() => {
    if (typeof document !== "undefined" && document.hidden) return;
    emit();
  }, 1000);
}

function stopClock() {
  if (intervalId == null || listeners.size > 0) return;
  window.clearInterval(intervalId);
  intervalId = null;
}

function onVisibility() {
  if (!document.hidden) emit();
}

export default function useSharedNow(enabled = true) {
  const [now, setNow] = useState(sharedNow);

  useEffect(() => {
    if (!enabled) return undefined;
    listeners.add(setNow);
    startClock();
    document.addEventListener("visibilitychange", onVisibility);
    setNow(sharedNow);
    return () => {
      listeners.delete(setNow);
      document.removeEventListener("visibilitychange", onVisibility);
      stopClock();
    };
  }, [enabled]);

  return now;
}
