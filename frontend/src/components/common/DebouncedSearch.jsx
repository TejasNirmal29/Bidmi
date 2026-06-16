import React, { useEffect, useRef, useState } from "react";
import { Input } from "antd";
import useDebouncedValue from "@hooks/useDebouncedValue";

/**
 * Search input that debounces before notifying the parent (API query).
 */
export default function DebouncedSearch({
  onDebouncedChange,
  delay = 400,
  ...inputProps
}) {
  const [input, setInput] = useState("");
  const debounced = useDebouncedValue(input, delay);
  const onChangeRef = useRef(onDebouncedChange);

  useEffect(() => {
    onChangeRef.current = onDebouncedChange;
  }, [onDebouncedChange]);

  useEffect(() => {
    onChangeRef.current?.(debounced.trim());
  }, [debounced]);

  return (
    <Input.Search
      {...inputProps}
      value={input}
      allowClear
      onChange={(event) => setInput(event.target.value)}
      onSearch={(value) => setInput(value)}
    />
  );
}
