/** Figma: Toolbar. Always there, never scrolls. Left: where you are. Right: what else you can open about it. */
import type { ComponentChildren, JSX } from "preact";
import "./toolbar.css";

export function Toolbar({ title, note, children }: { readonly title: string; readonly note: string; readonly children?: ComponentChildren }): JSX.Element {
  return (
    <header class="toolbar">
      <h1 class="toolbar__title type-title" title={title}>{title}</h1>
      <span class="toolbar__note type-interface" title={note}>{note}</span>
      {children !== undefined && <div class="toolbar__end">{children}</div>}
    </header>
  );
}

export function IconButton(props: { readonly label: string; readonly keys: string; readonly open: boolean; readonly onClick: () => void; readonly children: ComponentChildren }): JSX.Element {
  const { label, keys, open, onClick, children } = props;
  return (
    <button type="button" class={`icon-button${open ? " icon-button--open" : ""}`} aria-label={label} aria-expanded={open} title={`${label} (${keys})`} onClick={onClick}>
      {children}
    </button>
  );
}
