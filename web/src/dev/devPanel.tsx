/** Shown only with the mock back end: switches between the sample scenarios. */
import type { JSX } from "preact";
import { SCENARIOS, findScenario, type ScenarioId } from "../api/mock";
import "./devPanel.css";

export function DevPanel({ scenario, onScenario }: { readonly scenario: ScenarioId; readonly onScenario: (id: ScenarioId) => void }): JSX.Element {
  return (
    <label class="dev type-metadata">
      Sample data
      <select value={scenario} onChange={(e) => { const s = findScenario(e.currentTarget.value); if (s !== undefined) onScenario(s.id); }}>
        {SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
      </select>
    </label>
  );
}
