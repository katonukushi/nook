/**
 * The small subset of Markdown that Claude's replies use in nook: paragraphs,
 * "- " bullet lists, **bold** and `code`. Rendered as elements, never as HTML,
 * so text from the back end can't inject markup.
 */
import type { JSX } from "preact";

export type Inline =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "bold"; readonly text: string }
  | { readonly kind: "code"; readonly text: string };

export type Block =
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "list"; readonly items: readonly string[] };

export function parseInline(text: string): readonly Inline[] {
  const out: Inline[] = [];
  const pattern = /\*\*([^*]+)\*\*|`([^`]+)`/g;
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const start = match.index;
    if (start > last) out.push({ kind: "text", text: text.slice(last, start) });
    const [whole, bold, code] = match;
    if (bold !== undefined) out.push({ kind: "bold", text: bold });
    else if (code !== undefined) out.push({ kind: "code", text: code });
    last = start + whole.length;
  }
  if (last < text.length) out.push({ kind: "text", text: text.slice(last) });
  return out;
}

export function parseBlocks(text: string): readonly Block[] {
  const blocks: Block[] = [];
  let items: string[] = [];
  let para: string[] = [];
  const flush = (): void => {
    if (para.length) blocks.push({ kind: "paragraph", text: para.join(" ") });
    if (items.length) blocks.push({ kind: "list", items });
    para = [];
    items = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "") { flush(); continue; }
    const bullet = /^[-•*]\s+(.*)$/.exec(line);
    if (bullet?.[1] !== undefined) {
      if (para.length) { blocks.push({ kind: "paragraph", text: para.join(" ") }); para = []; }
      items.push(bullet[1]);
    } else {
      if (items.length) { blocks.push({ kind: "list", items }); items = []; }
      para.push(line);
    }
  }
  flush();
  return blocks;
}

function InlineText({ text }: { readonly text: string }): JSX.Element {
  return (
    <>
      {parseInline(text).map((part, i) => {
        switch (part.kind) {
          case "text": return part.text;
          case "bold": return <strong key={i}>{part.text}</strong>;
          case "code": return <code key={i} class="code">{part.text}</code>;
        }
      })}
    </>
  );
}

export function RichText({ text }: { readonly text: string }): JSX.Element {
  return (
    <>
      {parseBlocks(text).map((block, i) =>
        block.kind === "paragraph"
          ? <p key={i}><InlineText text={block.text} /></p>
          : <ul key={i}>{block.items.map((item, j) => <li key={j}><InlineText text={item} /></li>)}</ul>,
      )}
    </>
  );
}
