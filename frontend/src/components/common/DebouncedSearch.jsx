import React, { useEffect, useRef, useState } from "react";
import { Input } from "antd";
import useDebouncedValue from "@hooks/useDebouncedValue";

/**
 * Search input that debounces before notifying the parent (API query / filter).
 * Enter / search-button still applies immediately.
 */
export default function DebouncedSearch({
  onDebouncedChange,
  delay = 400,
  ...inputProps
}) {
  const [input, setInput] = useState("");
  const debounced = useDebouncedValue(input, delay);
  const onChangeRef = useRef(onDebouncedChange);
  const lastEmittedRef = useRef(undefined);

  useEffect(() => {
    onChangeRef.current = onDebouncedChange;
  }, [onDebouncedChange]);

  useEffect(() => {
    const next = debounced.trim();
    if (lastEmittedRef.current === next) return;
    lastEmittedRef.current = next;
    onChangeRef.current?.(next);
  }, [debounced]);

  return (
    <Input.Search
      {...inputProps}
      value={input}
      allowClear
      onChange={(event) => setInput(event.target.value)}
      onSearch={(value) => {
        const next = String(value ?? "").trim();
        setInput(value ?? "");
        if (lastEmittedRef.current === next) return;
        lastEmittedRef.current = next;
        onChangeRef.current?.(next);
      }}
    />
  );
}
