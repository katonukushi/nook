/**
 * Claude's replies as Markdown (#32). `marked` only splits the text into tokens; nook draws them
 * as elements. HTML in a reply stays visible text, images become links, and only web and mail
 * links can be clicked, so nothing in a transcript can load or run anything.
 */
import type { ComponentChildren, JSX } from "preact";
import { useMemo } from "preact/hooks";
import { marked, type MarkedToken, type Token, type Tokens } from "marked";
import { scrollable } from "../core/scrollable";
import "./richText.css";

const KNOWN: ReadonlySet<string> = new Set<MarkedToken["type"]>([
  "blockquote", "br", "checkbox", "code", "codespan", "def", "del", "em", "escape", "heading", "hr", "html", "image", "link", "list", "list_item",
  "paragraph", "space", "strong", "table", "text",
]);
/** marked also allows tokens of extensions; nook uses none. */
function isKnown(token: Token): token is MarkedToken {
  return KNOWN.has(token.type);
}

export function isSafeLink(href: string): boolean {
  return /^(https?:\/\/|mailto:)/i.test(href);
}

function Link({ href, children }: { readonly href: string; readonly children: ComponentChildren }): JSX.Element {
  return isSafeLink(href)
    ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
    : <span title={href}>{children}</span>;
}

function List({ list }: { readonly list: Tokens.List }): JSX.Element {
  const items = list.items.map((item, i) => (
    <li key={i} class={item.task ? "task" : undefined}>
      <Nodes tokens={item.tokens} />
    </li>
  ));
  return list.ordered ? <ol start={list.start === "" ? 1 : list.start}>{items}</ol> : <ul>{items}</ul>;
}

function Table({ table }: { readonly table: Tokens.Table }): JSX.Element {
  const cell = (c: Tokens.TableCell, i: number): JSX.Element =>
    c.header
      ? <th key={i} style={{ textAlign: c.align ?? "left" }}><Nodes tokens={c.tokens} /></th>
      : <td key={i} style={{ textAlign: c.align ?? "left" }}><Nodes tokens={c.tokens} /></td>;
  return (
    <div class="md-table">
      <table>
        <thead><tr>{table.header.map(cell)}</tr></thead>
        <tbody>{table.rows.map((row, i) => <tr key={i}>{row.map(cell)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Node({ token }: { readonly token: Token }): JSX.Element {
  if (!isKnown(token)) return <>{token.raw}</>;
  switch (token.type) {
    case "paragraph": return <p><Nodes tokens={token.tokens} /></p>;
    case "heading": return <p class={`md-heading md-heading--${String(Math.min(token.depth, 3))}`} role="heading" aria-level={token.depth + 1}><Nodes tokens={token.tokens} /></p>;
    case "list": return <List list={token} />;
    case "list_item": return <Nodes tokens={token.tokens} />;
    case "table": return <Table table={token} />;
    case "code": return <pre class="md-code type-code" {...scrollable}><code>{token.text}</code></pre>;
    case "blockquote": return <blockquote><Nodes tokens={token.tokens} /></blockquote>;
    case "hr": return <hr />;
    case "space": case "def": return <></>;
    case "strong": return <strong><Nodes tokens={token.tokens} /></strong>;
    case "em": return <em><Nodes tokens={token.tokens} /></em>;
    case "del": return <del><Nodes tokens={token.tokens} /></del>;
    case "codespan": return <code class="code">{token.text}</code>;
    case "br": return <br />;
    case "link": return <Link href={token.href}><Nodes tokens={token.tokens} /></Link>;
    case "image": return <Link href={token.href}>{token.text || token.href}</Link>;
    case "checkbox": return <input type="checkbox" checked={token.checked} disabled />;
    case "html": case "escape": return <>{token.type === "html" ? token.raw : token.text}</>;
    case "text": return "tokens" in token ? <Nodes tokens={token.tokens} /> : <>{token.text}</>;
  }
}

function Nodes({ tokens }: { readonly tokens: readonly Token[] }): JSX.Element {
  return <>{tokens.map((token, i) => <Node key={i} token={token} />)}</>;
}

/** Beyond these, drawing could freeze or crash the page. No real reply comes close. */
const MAX_LENGTH = 500_000;
const MAX_DEPTH = 100;

function isDeeper(tokens: readonly Token[], left: number): boolean {
  return left === 0 || tokens.some((t) => {
    if (!isKnown(t)) return false;
    if (t.type === "list") return isDeeper(t.items, left - 1);
    return "tokens" in t && isDeeper(t.tokens, left - 1);
  });
}

/** Null when the text is too long or too deeply nested to draw. */
function parse(text: string): readonly Token[] | null {
  if (text.length > MAX_LENGTH) return null;
  try {
    // `breaks`: a single line break stays one, as in every chat.
    const tokens = marked.lexer(text, { gfm: true, breaks: true });
    return isDeeper(tokens, MAX_DEPTH) ? null : tokens;
  } catch { return null; }
}

export function RichText({ text }: { readonly text: string }): JSX.Element {
  const tokens = useMemo(() => parse(text), [text]);
  return tokens === null ? <p class="md-plain">{text}</p> : <Nodes tokens={tokens} />;
}
