/** Figma: Copy button (Default, Copied). Copied returns to Default after 1.5 s. */
import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { CheckIcon } from "./icons";

export type CopyState = "idle" | "copied" | "failed";

export function useCopy(text: string): readonly [CopyState, () => void] {
  const [state, setState] = useState<CopyState>("idle");
  useEffect(() => {
    if (state === "idle") return undefined;
    const timer = setTimeout(() => { setState("idle"); }, 1500);
    return () => { clearTimeout(timer); };
  }, [state]);

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return [state, () => { void copy(); }];
}

export function CopyButton({ text, label = "Copy" }: { readonly text: string; readonly label?: string }): JSX.Element {
  const [state, copy] = useCopy(text);
  return (
    <button type="button" class={`copy type-interface-strong${state === "copied" ? " copy--done" : ""}`} onClick={copy}>
      {state === "copied" ? <><CheckIcon size={14} /> Copied</> : state === "failed" ? "Not copied" : label}
    </button>
  );
}
