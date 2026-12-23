/** Figma: Snippet. Something to paste somewhere else, with where it goes. */
import type { JSX } from "preact";
import { CopyButton } from "./copyButton";
import "./snippet.css";

export function Snippet({ label, text, copy = text }: { readonly label: string; readonly text: string; readonly copy?: string }): JSX.Element {
  return (
    <div class="snippet">
      <span class="snippet__text"><span class="snippet__label type-caption">{label}</span><code class="type-code">{text}</code></span>
      <CopyButton text={copy} />
    </div>
  );
}
