import { Tag, Tooltip } from "antd";
import {
  evaluationStatusMeta,
  rankMedalForPosition,
} from "@contracts/evaluation";

export function RankMedalTag({ rankPosition, rankLabel, showBadge = true }) {
  const medal = rankMedalForPosition(rankPosition);
  if (!medal?.emoji) {
    return rankLabel ? <Tag>{rankLabel}</Tag> : <Tag>—</Tag>;
  }

  return (
    <Tooltip title={showBadge && medal.badge ? medal.badge : medal.label}>
      <Tag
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
  if (!status) return <Tag>—</Tag>;
  const meta = evaluationStatusMeta(status);
  return <Tag color={meta.color}>{meta.label}</Tag>;
}

export function formatScore(value) {
  if (value == null || value === "") return "—";
  const num = Number(value);
  return Number.isFinite(num) ? num.toFixed(1) : "—";
}
