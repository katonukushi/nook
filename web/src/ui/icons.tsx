/** Figma: Icon. 16 px, a 1.5 px line, in the colour of the text around it. The paths are the Figma exports. */
import type { JSX } from "preact";

const icon = (...lines: readonly string[]) => (): JSX.Element => (
  <svg class="icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    {lines.map((d) => <path key={d} d={d} />)}
  </svg>
);

export const SearchIcon = icon("M11.25 7C11.25 9.34721 9.34721 11.25 7 11.25C4.65279 11.25 2.75 9.34721 2.75 7C2.75 4.65279 4.65279 2.75 7 2.75C9.34721 2.75 11.25 4.65279 11.25 7Z", "M10.2 10.2L13.5 13.5");
export const ChevronRightIcon = icon("M6 4L10 8L6 12");
export const ChevronDownIcon = icon("M4 6L8 10L12 6");
export const ConversationIcon = icon("M2.5 4H13.5M2.5 8H13.5M2.5 12H8.5");
export const TerminalIcon = icon("M3.5 5L6.5 8L3.5 11M8.5 11.5H12.5");
export const SidebarIcon = icon("M4 3H12C13.1046 3 14 3.89543 14 5V11C14 12.1046 13.1046 13 12 13H4C2.89543 13 2 12.1046 2 11V5C2 3.89543 2.89543 3 4 3Z", "M6 3V13");
export const DetailsIcon = icon("M4 3H12C13.1046 3 14 3.89543 14 5V11C14 12.1046 13.1046 13 12 13H4C2.89543 13 2 12.1046 2 11V5C2 3.89543 2.89543 3 4 3Z", "M10 3V13");
export const CheckIcon = icon("M3.5 8.5L6.5 11.5L12.5 4.5");
export const ContextIcon = icon("M8 2.5L13.5 5.5L8 8.5L2.5 5.5L8 2.5Z", "M2.5 8.5L8 11.5L13.5 8.5");
export const SettingsIcon = icon("M2.5 5H8.5M12.5 5H13.5M2.5 11H3.5M7.5 11H13.5", "M12.25 5C12.25 5.9665 11.4665 6.75 10.5 6.75C9.5335 6.75 8.75 5.9665 8.75 5C8.75 4.0335 9.5335 3.25 10.5 3.25C11.4665 3.25 12.25 4.0335 12.25 5Z", "M7.25 11C7.25 11.9665 6.4665 12.75 5.5 12.75C4.5335 12.75 3.75 11.9665 3.75 11C3.75 10.0335 4.5335 9.25 5.5 9.25C6.4665 9.25 7.25 10.0335 7.25 11Z");
