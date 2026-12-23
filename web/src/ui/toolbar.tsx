/** Figma: Toolbar. Always there, never scrolls. Left: where you are. Right: what else you can open about it. */
import type { ComponentChildren, JSX } from "preact";
import "./toolbar.css";

export function Toolbar({ title, note, tabs, children }: { readonly title: string; readonly note?: string; readonly tabs?: JSX.Element; readonly children?: ComponentChildren }): JSX.Element {
  return (
    <header class="toolbar">
      <h1 class={`toolbar__title type-title${tabs === undefined ? "" : " toolbar__title--page"}`} title={title}>{title}</h1>
      {note !== undefined && <span class="toolbar__note type-interface" title={note}>{note}</span>}
      {tabs}
      {children !== undefined && <div class="toolbar__end">{children}</div>}
    </header>
  );
}

export function Tabs<T extends string>(props: { readonly label: string; readonly tabs: readonly { readonly id: T; readonly label: string }[]; readonly open: T; readonly onOpen: (id: T) => void }): JSX.Element {
  const { label, tabs, open, onOpen } = props;
  return (
    <nav class="tabs" aria-label={label}>
      {tabs.map((tab) => (
        <button key={tab.id} type="button" class={`tab type-interface-strong${tab.id === open ? " tab--open" : ""}`} aria-current={tab.id === open ? "page" : undefined} onClick={() => { onOpen(tab.id); }}>{tab.label}</button>
      ))}
    </nav>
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
