/** Figma: Copy button (Default, Copied). Copied returns to Default after 1.5 s. */
import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { CheckIcon } from "./icons";

export function CopyButton({ text, label = "Copy" }: { readonly text: string; readonly label?: string }): JSX.Element {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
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

  return (
    <button type="button" class={`copy type-compact-label${state === "copied" ? " copy--done" : ""}`} onClick={() => { void copy(); }}>
      {state === "copied" ? <><CheckIcon size={14} /> Copied</> : state === "failed" ? "Not copied" : label}
    </button>
  );
}
