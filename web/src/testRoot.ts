import { render } from "preact";
import { onTestFinished } from "vitest";

/** An element to render into. It is emptied when the test ends: a late update after jsdom is gone fails the whole run. */
export function testRoot(): HTMLElement {
  const root = document.createElement("div");
  onTestFinished(() => { render(null, root); });
  return root;
}
