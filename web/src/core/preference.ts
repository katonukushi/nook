/** A choice about what this browser shows. It never leaves the browser: nook has no writable API. */
import { useCallback, useState } from "preact/hooks";

function stored(key: string): string | null {
  try { return window.localStorage.getItem(`nook.${key}`); } catch { return null; }
}

export function useSwitch(key: string, initial: boolean): readonly [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => { const value = stored(key); return value === null ? initial : value === "on"; });
  const change = useCallback((next: boolean) => {
    setOn(next);
    try { window.localStorage.setItem(`nook.${key}`, next ? "on" : "off"); } catch { /* Private mode: it lasts until the tab closes. */ }
  }, [key]);
  return [on, change];
}
