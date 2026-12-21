/**
 * Shown only with the mock back end. Lists every command the front end sent
 * (the placeholders you can catch), and switches between the prototype scenarios.
 */
import type { JSX } from "preact";
import { useEffect, useState } from "preact/hooks";
import type { Command } from "@nook/contract";
import { SCENARIOS, findScenario, type ScenarioId } from "../api/mock";
import type { DispatchRecord, Dispatcher } from "../core/dispatch";
import "./devPanel.css";

function payload(command: Command): string {
  const rest = Object.fromEntries(Object.entries(command).filter(([key]) => key !== "type"));
  return Object.keys(rest).length ? JSON.stringify(rest) : "";
}

export function DevPanel(props: {
  readonly dispatcher: Dispatcher;
  readonly scenario: ScenarioId;
  readonly onScenario: (id: ScenarioId) => void;
}): JSX.Element {
  const [records, setRecords] = useState<readonly DispatchRecord[]>(props.dispatcher.records());
  const [open, setOpen] = useState(false);
  useEffect(() => props.dispatcher.onChange(setRecords), [props.dispatcher]);

  return (
    <div class="dev">
      {open && (
        <section class="dev__panel" aria-label="Mock back end">
          <header class="dev__head">
            <strong class="type-ui-emphasis">Mock back end</strong>
            <label class="type-metadata">
              Scenario{" "}
              <select
                value={props.scenario}
                onChange={(e) => { const s = findScenario(e.currentTarget.value); if (s) props.onScenario(s.id); }}
              >
                {SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
          </header>
          <p class="dev__hint type-metadata">Commands are accepted and change nothing. This is what the front end asked for:</p>
          <ol class="dev__log">
            {records.length === 0 && <li class="type-metadata dev__empty">Nothing sent yet. Click a button.</li>}
            {[...records].reverse().map((r) => (
              <li key={r.seq}>
                <span class="dev__type type-code">{r.command.type}</span>
                <span class="dev__payload type-code">{payload(r.command)}</span>
                <span class="dev__result type-metadata">{r.result === "pending" ? "…" : r.result.ok ? "ok" : r.result.error}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
      <button type="button" class="dev__toggle type-compact-label" aria-expanded={open} onClick={() => { setOpen(!open); }}>
        Mock back end (pipeline test) · {records.length}
      </button>
    </div>
  );
}
