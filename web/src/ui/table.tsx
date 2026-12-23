/** Figma: Table. No boxes: a small header, a line under every row, numbers on the right. Long ones start folded. */
import type { ComponentChildren, JSX } from "preact";
import { useState } from "preact/hooks";
import "./table.css";

export interface Column { readonly label: string; readonly kind: "name" | "wide" | "number" | "last" }
export interface TableRow { readonly key: string; readonly cells: readonly ComponentChildren[] }

/** The rows worth seeing come first. */
const FOLDED = 8;

export function Table({ columns, rows }: { readonly columns: readonly Column[]; readonly rows: readonly TableRow[] }): JSX.Element {
  const [all, setAll] = useState(false);
  return (
    <div class="table">
      <table>
        <thead class="type-caption"><tr>{columns.map(({ label, kind }) => <th key={label} scope="col" class={`col-${kind}`}>{label}</th>)}</tr></thead>
        <tbody class="type-interface">
          {(all ? rows : rows.slice(0, FOLDED)).map(({ key, cells }) => (
            <tr key={key}>{cells.map((cell, i) => <td key={i} class={`col-${columns[i]?.kind ?? "wide"}`}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
      {rows.length > FOLDED && (
        <button type="button" class="table__more type-interface" aria-expanded={all} onClick={() => { setAll(!all); }}>{all ? "Show less" : `Show all ${String(rows.length)}`}</button>
      )}
    </div>
  );
}
