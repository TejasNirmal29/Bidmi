import { Tag, Tooltip } from "antd";
import {
  evaluationStatusMeta,
  rankMedalForPosition,
} from "@contracts/evaluation";

/** Map antd status tokens to preset colors — status Tags can look blank in v6. */
function readableTagColor(color) {
  switch (color) {
    case "success":
      return "green";
    case "error":
      return "red";
    case "processing":
      return "blue";
    case "warning":
      return "orange";
    default:
      return color || "default";
  }
}

export function RankMedalTag({ rankPosition, rankLabel, showBadge = true }) {
  const medal = rankMedalForPosition(rankPosition);
  if (!medal?.emoji) {
    return rankLabel ? (
      <Tag variant="outlined">{rankLabel}</Tag>
    ) : (
      <Tag variant="outlined">—</Tag>
    );
  }

  return (
    <Tooltip title={showBadge && medal.badge ? medal.badge : medal.label}>
      <Tag
        variant="outlined"
        color={
          medal.ribbon === "gold"
            ? "gold"
            : medal.ribbon === "silver"
              ? "default"
              : "orange"
        }
        style={{ fontWeight: 600 }}
      >
        {medal.emoji} {medal.label}
      </Tag>
    </Tooltip>
  );
}

export function EvaluationStatusTag({ status }) {
  if (!status) return <Tag variant="outlined">—</Tag>;
  const meta = evaluationStatusMeta(status);
  return (
    <Tag
      color={readableTagColor(meta.color)}
      variant="outlined"
      style={{ fontWeight: 600 }}
    >
      {meta.label}
    </Tag>
  );
}

export function AwardStatusTag({ status }) {
  const label = status == null || status === "" ? null : String(status);
  if (!label) return <Tag variant="outlined">—</Tag>;

  let color = "default";
  if (label === "Awarded") color = "green";
  else if (label === "Award Recommended") color = "gold";
  else if (label === "Ranked" || label === "Live") color = "blue";
  else if (
    label === "Not Selected" ||
    label === "Rejected" ||
    label === "Disqualified"
  ) {
    color = "red";
  } else if (label === "Cancelled") color = "default";
  else if (label === "Pending") color = "orange";

  return (
    <Tag color={color} variant="outlined" style={{ fontWeight: 600 }}>
      {label}
    </Tag>
  );
}

export function formatScore(value) {
  if (value == null || value === "") return "—";
  const num = Number(value);
  return Number.isFinite(num) ? num.toFixed(1) : "—";
}
