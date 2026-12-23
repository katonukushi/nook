/** The palette or the sidebar of a narrow window lies over the page: its shortcuts have to wait. */
export function pageIsCovered(): boolean {
  return document.querySelector("dialog[open], main[inert]") !== null;
}
