import { render } from "preact";
import "@fontsource-variable/inter";
import "@fontsource/roboto-mono/400.css";
import "./styles/tokens.css";
import "./styles/base.css";
import { createHttpApi } from "./api/http";
import { createMockApi, findScenario } from "./api/mock";
import { App } from "./app/app";
import { readBackend } from "./app/backend";
import { hashOf } from "./core/view";

const root = document.getElementById("app");
if (root === null) throw new Error("Missing #app element");

// The back end is chosen at build time (web/package.json scripts), never by default.
if (readBackend(import.meta.env.VITE_NOOK_BACKEND) === "mock") {
  const scenario = findScenario(new URLSearchParams(window.location.search).get("scenario") ?? "running");
  if (window.location.hash === "" && scenario?.view != null) window.history.replaceState(null, "", hashOf(scenario.view));
  const mock = createMockApi(scenario?.id);
  render(<App api={mock} mock={mock} />, root);
} else {
  render(<App api={createHttpApi(import.meta.env.VITE_NOOK_API_URL ?? window.location.origin)} />, root);
}
