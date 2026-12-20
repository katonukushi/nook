import type { JSX } from "preact";

interface IconProps { readonly size?: number }

function Svg({ size = 20, children }: IconProps & { readonly children: JSX.Element | JSX.Element[] }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
      {children}
    </svg>
  );
}

export const PlusIcon = (p: IconProps): JSX.Element => <Svg {...p}><path d="M10 4v12M4 10h12" stroke-width="1.6" stroke-linecap="round" /></Svg>;
export const MicIcon = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="7.5" y="2.5" width="5" height="9" rx="2.5" stroke-width="1.5" />
    <path d="M4.5 9.5a5.5 5.5 0 0 0 11 0M10 15v2.5" stroke-width="1.5" stroke-linecap="round" />
  </Svg>
);
export const SendIcon = (p: IconProps): JSX.Element => <Svg {...p}><path d="M10 15.5v-11M5.5 9L10 4.5 14.5 9" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></Svg>;
export const StopIcon = (p: IconProps): JSX.Element => <Svg {...p}><rect x="5.5" y="5.5" width="9" height="9" rx="1.5" fill="currentColor" stroke="none" /></Svg>;
export const ChevronDownIcon = (p: IconProps): JSX.Element => <Svg {...p}><path d="M6 8l4 4 4-4" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></Svg>;
export const ChevronRightIcon = (p: IconProps): JSX.Element => <Svg {...p}><path d="M8 6l4 4-4 4" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></Svg>;
export const CloseIcon = (p: IconProps): JSX.Element => <Svg {...p}><path d="M6 6l8 8M14 6l-8 8" stroke-width="1.5" stroke-linecap="round" /></Svg>;
export const CheckIcon = (p: IconProps): JSX.Element => <Svg {...p}><path d="M5 10.5l3.5 3.5L15 7" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></Svg>;
export const ArchiveIcon = (p: IconProps): JSX.Element => (
  <Svg {...p}>
    <rect x="3" y="4" width="14" height="4" rx="1" stroke-width="1.5" />
    <path d="M4.5 8v7a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V8M8 11h4" stroke-width="1.5" stroke-linecap="round" />
  </Svg>
);
export const GearIcon = (p: IconProps): JSX.Element => (
  <svg width={p.size ?? 20} height={p.size ?? 20} viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true">
    <circle cx="12" cy="12" r="3" stroke-width="1.6" />
    <path stroke-width="1.6" stroke-linejoin="round" d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
  </svg>
);
