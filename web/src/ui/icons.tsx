import type { JSX } from "preact";

interface IconProps { readonly size?: number }

function Svg({ size = 20, children }: IconProps & { readonly children: JSX.Element | JSX.Element[] }): JSX.Element {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
      {children}
    </svg>
  );
}

export const ChevronDownIcon = (p: IconProps): JSX.Element => <Svg {...p}><path d="M6 8l4 4 4-4" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></Svg>;
export const ChevronRightIcon = (p: IconProps): JSX.Element => <Svg {...p}><path d="M8 6l4 4-4 4" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></Svg>;
export const CheckIcon = (p: IconProps): JSX.Element => <Svg {...p}><path d="M5 10.5l3.5 3.5L15 7" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" /></Svg>;
