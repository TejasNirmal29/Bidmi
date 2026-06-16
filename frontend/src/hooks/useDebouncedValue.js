import { useDebounce } from "use-debounce";

/** Debounce a value — backed by `use-debounce` for consistent timing. */
export default function useDebouncedValue(value, delay = 400) {
  const [debounced] = useDebounce(value, delay);
  return debounced;
}
