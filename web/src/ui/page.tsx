/** Figma: Page and Section. One column under the toolbar; sections have a title and at most one line under it. */
import type { ComponentChildren, JSX } from "preact";
import { scrollable } from "../core/scrollable";
import "./page.css";

export function Page({ wide = false, children }: { readonly wide?: boolean; readonly children: ComponentChildren }): JSX.Element {
  return <div class="page" {...scrollable}><div class={`page__column${wide ? " page__column--wide" : ""}`}>{children}</div></div>;
}

export function Section({ title, note, children }: { readonly title: string; readonly note?: string; readonly children: ComponentChildren }): JSX.Element {
  return (
    <section class="section">
      <h2 class="type-title">{title}</h2>
      {note !== undefined && <p class="section__note type-interface">{note}</p>}
      <div class="section__body">{children}</div>
    </section>
  );
}
