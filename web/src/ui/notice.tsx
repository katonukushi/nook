/** Figma: Notice. One thing worth knowing, and what you can do about it. */
import type { ComponentChildren, JSX } from "preact";
import "./notice.css";

export function Notice({ kind, title, children }: { readonly kind: "neutral" | "problem"; readonly title: string; readonly children: ComponentChildren }): JSX.Element {
  return (
    <div class={`notice notice--${kind}`} role="note">
      <strong class="notice__title type-interface-strong">{title}</strong>
      {children}
    </div>
  );
}
