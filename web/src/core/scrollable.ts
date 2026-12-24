/**
 * For what scrolls but has no control inside: Tab reaches it, so the arrows can scroll it (Safari does not do this by itself).
 * A click must not: ↑, ↓ and Enter belong to the session list and the dock until a control has the focus.
 */
export const scrollable = {
  tabIndex: 0,
  onFocus: (e: { readonly currentTarget: HTMLElement; readonly target: EventTarget | null }): void => {
    if (e.target === e.currentTarget && !e.currentTarget.matches(":focus-visible")) e.currentTarget.blur();
  },
} as const;
