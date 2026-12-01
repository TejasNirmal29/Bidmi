import React, { memo, useMemo } from "react";
import useSharedNow from "@hooks/useSharedNow";
import { formatDateTime } from "@utils/buyer/format";
import {
  getBiddingEndsAt,
  isBiddingWindowOpen,
  pad2,
  remainingTone,
  splitRemaining,
  toTimestamp,
} from "@utils/rfq/countdown";

const UNITS = [
  { key: "days", label: "Days" },
  { key: "hours", label: "Hours" },
  { key: "minutes", label: "Mins" },
  { key: "seconds", label: "Secs" },
];

function statusCopy(tone, ended) {
  if (ended) return "Bidding closed";
  if (tone === "urgent") return "Closing soon";
  if (tone === "warn") return "Less than a day left";
  return "Time left to submit";
}

function DeadlineCountdown({
  endsAt,
  endedLabel = "Closed",
  variant = "banner",
  forceEnded = false,
  noCard = false,
}) {
  const target = toTimestamp(endsAt);
  const remainingMs = target == null ? 0 : target - Date.now();
  const live = Boolean(target) && !forceEnded && remainingMs > 0;
  const now = useSharedNow(live);

  const parts = useMemo(() => {
    if (target == null) return null;
    const ms = forceEnded ? 0 : target - now;
    return splitRemaining(ms);
  }, [forceEnded, now, target]);

  if (target == null || !parts) return null;

  const ended = forceEnded || parts.total <= 0;
  const tone = ended ? "ended" : remainingTone(parts.total);
  const unitValues = {
    days: pad2(parts.days),
    hours: pad2(parts.hours),
    minutes: pad2(parts.minutes),
    seconds: pad2(parts.seconds),
  };

  if (variant === "inline") {
    return (
      <div className={`deadline-countdown deadline-countdown--inline is-${tone}`}>
        <div className="deadline-countdown__value">
          {ended
            ? endedLabel
            : `${parts.days}d ${pad2(parts.hours)}:${pad2(parts.minutes)}:${pad2(parts.seconds)}`}
        </div>
        <div className="deadline-countdown__when">{formatDateTime(target)}</div>
      </div>
    );
  }

  return (
    <div
      className={`deadline-countdown deadline-countdown--banner is-${tone}`}
      style={
        noCard
          ? {
              border: "none",
              background: "transparent",
              boxShadow: "none",
              padding: 0,
              margin: 0,
              minHeight: "auto",
            }
          : undefined
      }
    >
      <div className="deadline-countdown__head">
        <div>
          <div className="deadline-countdown__label">Submission deadline</div>
          <div className="deadline-countdown__status">{statusCopy(tone, ended)}</div>
        </div>
        <div className="deadline-countdown__when">{formatDateTime(target)}</div>
      </div>
      {ended ? (
        <div className="deadline-countdown__ended">{endedLabel}</div>
      ) : (
        <div className="deadline-countdown__units" aria-label={statusCopy(tone, ended)}>
          {UNITS.map((unit, index) => (
            <React.Fragment key={unit.key}>
              {index > 0 ? (
                <span className="deadline-countdown__sep" aria-hidden>
                  :
                </span>
              ) : null}
              <div className="deadline-countdown__unit">
                <span className="deadline-countdown__digit">{unitValues[unit.key]}</span>
                <span className="deadline-countdown__unit-label">{unit.label}</span>
              </div>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}

function RfqCountdownsInner({ rfq, variant = "banner", noCard = false }) {
  if (!rfq) return null;

  const biddingEnds = getBiddingEndsAt(rfq);
  if (!biddingEnds) return variant === "inline" ? "—" : null;

  const isOpen = isBiddingWindowOpen(rfq);
  const endedLabel = rfq.status === "PUBLISHED" ? "Not open yet" : "Closed";

  return (
    <DeadlineCountdown
      endsAt={biddingEnds}
      endedLabel={endedLabel}
      variant={variant}
      forceEnded={!isOpen}
      noCard={noCard}
    />
  );
}

export const RfqCountdowns = memo(RfqCountdownsInner);
export default memo(DeadlineCountdown);
