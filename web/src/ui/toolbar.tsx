/** Figma: Toolbar. Always there, never scrolls. Left: where you are. Right: what else you can open about it. */
import { createContext, type ComponentChildren, type JSX } from "preact";
import { useContext, useEffect, useRef } from "preact/hooks";
import { SidebarIcon } from "./icons";
import "./toolbar.css";

/** Opens the sidebar in a narrow window. The app provides it, so that every page has the button. */
export const OpenSidebar = createContext<(() => void) | null>(null);

export interface ToolbarProps {
  /** Without one only the button for the sidebar shows: while a page loads, or when there is none. */
  readonly title?: string;
  /** In a narrow window only the first one shows. */
  readonly facts?: readonly string[];
  readonly tabs?: JSX.Element;
  readonly children?: ComponentChildren;
}

export function Toolbar({ title, facts = [], tabs, children }: ToolbarProps): JSX.Element {
  const openSidebar = useContext(OpenSidebar);
  const [first, ...more] = facts;
  return (
    <header class="toolbar">
      {openSidebar !== null && <button type="button" class="icon-button toolbar__sidebar" aria-label="Show the sidebar" title="Show the sidebar" onClick={openSidebar}><SidebarIcon /></button>}
      {title !== undefined && <h1 class={`toolbar__title type-title${tabs === undefined ? "" : " toolbar__title--page"}`} title={title}>{title}</h1>}
      {first !== undefined && <span class="toolbar__note type-interface" title={facts.join(" · ")}>{first}{more.length > 0 && <span class="toolbar__more"> · {more.join(" · ")}</span>}</span>}
      {tabs}
      {children !== undefined && <div class="toolbar__end">{children}</div>}
    </header>
  );
}

export function Tabs<T extends string>(props: { readonly label: string; readonly tabs: readonly { readonly id: T; readonly label: string }[]; readonly open: T; readonly onOpen: (id: T) => void }): JSX.Element {
  const { label, tabs, open, onOpen } = props;
  const list = useRef<HTMLElement>(null);
  // In a narrow window the tabs scroll: the open one has to be in sight.
  useEffect(() => {
    const nav = list.current;
    if (nav === null) return;
    const show = (): void => {
      const all = nav.getBoundingClientRect();
      const tab = nav.querySelector(".tab--open")?.getBoundingClientRect();
      if (tab === undefined) return;
      if (tab.right > all.right) nav.scrollLeft += tab.right - all.right;
      else if (tab.left < all.left) nav.scrollLeft -= all.left - tab.left;
    };
    show();
    const resized = new ResizeObserver(show);
    resized.observe(nav);
    return () => { resized.disconnect(); };
  }, [open]);
  return (
    <nav ref={list} class="tabs" aria-label={label}>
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
