import React, { useCallback, useEffect, useRef } from "react";
import { Button, Space } from "antd";
import {
  BoldOutlined,
  ItalicOutlined,
  OrderedListOutlined,
  UnorderedListOutlined,
} from "@ant-design/icons";

function sanitizeHtml(value = "") {
  return String(value)
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/javascript:/gi, "");
}

export function RichTextHtml({ html, empty = "—" }) {
  const cleaned = sanitizeHtml(html || "").trim();
  if (!cleaned) return empty;
  return (
    <div
      className="rfq-rich-text"
      dangerouslySetInnerHTML={{ __html: cleaned }}
    />
  );
}

export default function RichTextEditor({
  value,
  onChange,
  placeholder = "Write terms and conditions…",
  minHeight = 140,
}) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const next = value || "";
    if (el.innerHTML !== next) {
      el.innerHTML = next;
    }
  }, [value]);

  const emit = useCallback(() => {
    const html = sanitizeHtml(ref.current?.innerHTML ?? "");
    onChange?.(html === "<br>" ? "" : html);
  }, [onChange]);

  const command = (cmd) => {
    document.execCommand(cmd, false);
    ref.current?.focus();
    emit();
  };

  return (
    <div
      style={{
        border: "1px solid var(--ant-color-border, #d9d9d9)",
        borderRadius: 8,
        overflow: "hidden",
      }}
    >
      <Space size={4} style={{ padding: "6px 8px", borderBottom: "1px solid #f0f0f0" }}>
        <Button size="small" icon={<BoldOutlined />} onMouseDown={(e) => { e.preventDefault(); command("bold"); }} />
        <Button size="small" icon={<ItalicOutlined />} onMouseDown={(e) => { e.preventDefault(); command("italic"); }} />
        <Button size="small" icon={<UnorderedListOutlined />} onMouseDown={(e) => { e.preventDefault(); command("insertUnorderedList"); }} />
        <Button size="small" icon={<OrderedListOutlined />} onMouseDown={(e) => { e.preventDefault(); command("insertOrderedList"); }} />
      </Space>
      <div
        ref={ref}
        contentEditable
        role="textbox"
        aria-label={placeholder}
        data-placeholder={placeholder}
        onInput={emit}
        onBlur={emit}
        style={{
          minHeight,
          padding: 12,
          outline: "none",
        }}
      />
    </div>
  );
}
