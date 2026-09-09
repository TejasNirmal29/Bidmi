import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Button,
  Flex,
  Input,
  Space,
  Typography,
  Tooltip,
} from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  PlusOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import {
  clausesFromDefaultTemplate,
  parseTermsDocument,
  serializeTerms,
} from "@utils/termsClauses";

const { TextArea } = Input;
const { Text: AntText } = Typography;

/**
 * Structured numbered terms editor for RFQ (html) and PO/settings (plain).
 * Ant Design Form-compatible via value / onChange.
 */
export default function TermsClausesEditor({
  value,
  onChange,
  format = "plain",
  template = "po",
  disabled = false,
  maxClauses = 40,
  maxClauseLength = 800,
  maxLength = 12000,
  showRestore = true,
  minHeight,
}) {
  const parsed = useMemo(() => parseTermsDocument(value), [value]);
  const [title, setTitle] = useState(parsed.title);
  const [clauses, setClauses] = useState(
    parsed.clauses.length ? parsed.clauses : [""],
  );
  const lastEmittedRef = useRef(value ?? "");

  useEffect(() => {
    if ((value ?? "") === (lastEmittedRef.current ?? "")) return;
    lastEmittedRef.current = value ?? "";
    const next = parseTermsDocument(value);
    setTitle(next.title);
    setClauses(next.clauses.length ? next.clauses : [""]);
  }, [value]);

  const emit = (nextTitle, nextClauses) => {
    const serialized = serializeTerms(
      { title: nextTitle, clauses: nextClauses },
      format,
    );
    if (serialized.length > maxLength) return;
    lastEmittedRef.current = serialized;
    onChange?.(serialized);
  };

  const updateTitle = (next) => {
    setTitle(next);
    emit(next, clauses);
  };

  const updateClause = (index, text) => {
    const next = clauses.map((c, i) => (i === index ? text : c));
    setClauses(next);
    emit(title, next);
  };

  const addClause = () => {
    if (clauses.length >= maxClauses) return;
    const next = [...clauses, ""];
    setClauses(next);
    emit(title, next);
  };

  const removeClause = (index) => {
    const next =
      clauses.length <= 1
        ? [""]
        : clauses.filter((_, i) => i !== index);
    setClauses(next);
    emit(title, next);
  };

  const moveClause = (index, direction) => {
    const target = index + direction;
    if (target < 0 || target >= clauses.length) return;
    const next = [...clauses];
    [next[index], next[target]] = [next[target], next[index]];
    setClauses(next);
    emit(title, next);
  };

  const applyTemplate = () => {
    const starter = clausesFromDefaultTemplate(template);
    setTitle(starter.title);
    setClauses(starter.clauses);
    emit(starter.title, starter.clauses);
  };

  const filledCount = clauses.filter((c) => String(c).trim()).length;
  const serializedLength = serializeTerms(
    { title, clauses },
    format,
  ).length;

  return (
    <div
      className="terms-clauses-editor"
      style={minHeight ? { minHeight } : undefined}
    >
      <Flex
        justify="space-between"
        align="flex-start"
        gap={12}
        wrap="wrap"
        className="terms-clauses-editor__toolbar"
      >
        <div>
          <AntText strong>Structured clauses</AntText>
          <div>
            <AntText type="secondary" style={{ fontSize: 13 }}>
              One clear point per row. Numbering is applied automatically.
            </AntText>
          </div>
        </div>
        <Space wrap size={8}>
          {showRestore ? (
            <Button
              type="default"
              icon={<ReloadOutlined />}
              disabled={disabled}
              onClick={applyTemplate}
            >
              Use starter template
            </Button>
          ) : null}
          <Button
            type="dashed"
            icon={<PlusOutlined />}
            disabled={disabled || clauses.length >= maxClauses}
            onClick={addClause}
          >
            Add clause
          </Button>
        </Space>
      </Flex>

      <div className="terms-clauses-editor__title">
        <AntText type="secondary" style={{ fontSize: 12 }}>
          Document title
        </AntText>
        <Input
          value={title}
          disabled={disabled}
          maxLength={120}
          placeholder={
            template === "rfq" ? "Terms and conditions" : "Terms of Purchase"
          }
          onChange={(e) => updateTitle(e.target.value)}
          style={{ marginTop: 4 }}
        />
      </div>

      <ol className="terms-clauses-editor__list">
        {clauses.map((clause, index) => (
          <li key={`clause-${index}`} className="terms-clauses-editor__row">
            <div className="terms-clauses-editor__num" aria-hidden>
              {index + 1}
            </div>
            <TextArea
              value={clause}
              disabled={disabled}
              maxLength={maxClauseLength}
              autoSize={{ minRows: 2, maxRows: 6 }}
              placeholder={`Clause ${index + 1} — e.g. delivery, payment, warranty…`}
              onChange={(e) => updateClause(index, e.target.value)}
              className="terms-clauses-editor__input"
            />
            <Space
              direction="vertical"
              size={4}
              className="terms-clauses-editor__actions"
            >
              <Tooltip title="Move up">
                <Button
                  size="small"
                  type="text"
                  icon={<ArrowUpOutlined />}
                  disabled={disabled || index === 0}
                  onClick={() => moveClause(index, -1)}
                  aria-label={`Move clause ${index + 1} up`}
                />
              </Tooltip>
              <Tooltip title="Move down">
                <Button
                  size="small"
                  type="text"
                  icon={<ArrowDownOutlined />}
                  disabled={disabled || index === clauses.length - 1}
                  onClick={() => moveClause(index, 1)}
                  aria-label={`Move clause ${index + 1} down`}
                />
              </Tooltip>
              <Tooltip title="Remove clause">
                <Button
                  size="small"
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  disabled={disabled || (clauses.length === 1 && !clause.trim())}
                  onClick={() => removeClause(index)}
                  aria-label={`Remove clause ${index + 1}`}
                />
              </Tooltip>
            </Space>
          </li>
        ))}
      </ol>

      <Flex justify="space-between" wrap="wrap" gap={8}>
        <AntText type="secondary" style={{ fontSize: 12 }}>
          {filledCount} clause{filledCount === 1 ? "" : "s"}
          {clauses.length >= maxClauses ? ` · max ${maxClauses}` : ""}
        </AntText>
        <AntText type="secondary" style={{ fontSize: 12 }}>
          {serializedLength.toLocaleString()} / {maxLength.toLocaleString()}{" "}
          characters
        </AntText>
      </Flex>
    </div>
  );
}

/** Read-only numbered display for PO / vendor views. */
export function TermsClausesDisplay({ value, empty = "—" }) {
  const { title, clauses } = useMemo(
    () => parseTermsDocument(value),
    [value],
  );
  const filled = clauses.map((c) => c.trim()).filter(Boolean);
  if (!filled.length && !String(title ?? "").trim()) {
    return <AntText type="secondary">{empty}</AntText>;
  }

  return (
    <div className="terms-clauses-display">
      {title ? (
        <AntText strong className="terms-clauses-display__title">
          {title}
        </AntText>
      ) : null}
      <ol className="terms-clauses-display__list">
        {filled.map((clause, index) => (
          <li key={`display-${index}`}>{clause}</li>
        ))}
      </ol>
    </div>
  );
}
