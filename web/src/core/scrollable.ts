/**
 * For what scrolls but has no control inside: Tab reaches it, so the arrows can scroll it (Safari does not do this by itself).
 * A click must not: ↑, ↓ and Enter belong to the session list and the dock until a control has the focus.
 * Taking the focus away afterwards would also end the selection of text, so it is not focusable while the mouse goes down.
 */
export const scrollable = {
  tabIndex: 0,
  onMouseDown: ({ currentTarget }: { readonly currentTarget: HTMLElement }): void => {
    currentTarget.removeAttribute("tabindex");
    setTimeout(() => { currentTarget.tabIndex = 0; });
  },
} as const;
