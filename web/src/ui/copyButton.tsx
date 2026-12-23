/** Figma: Button with the label Copy (Default, Copied). Copied returns to Default after 1.5 s. */
import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import { CheckIcon } from "./icons";
import "./copyButton.css";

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

export function CopyFace({ state, label }: { readonly state: CopyState; readonly label: string }): JSX.Element {
  return state === "copied" ? <><CheckIcon /> Copied</> : <>{state === "failed" ? "Not copied" : label}</>;
}

export function CopyButton({ text, label = "Copy" }: { readonly text: string; readonly label?: string }): JSX.Element {
  const [state, copy] = useCopy(text);
  return (
    <button type="button" class="copy type-interface-strong" onClick={copy}><CopyFace state={state} label={label} /></button>
  );
}
