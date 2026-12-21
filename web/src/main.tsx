import { render } from "preact";
import "@fontsource-variable/inter";
import "@fontsource/roboto-mono/400.css";
import "./styles/tokens.css";
import "./styles/base.css";
import { createHttpApi } from "./api/http";
import { createMockApi, findScenario, type MockApi } from "./api/mock";
import type { NookApi } from "@nook/contract";
import { App } from "./app/app";
import { readBackend } from "./app/backend";
import { createDispatcher } from "./core/dispatch";

// The back end is chosen at build time (web/package.json scripts), never by default.

const backend = readBackend(import.meta.env.VITE_NOOK_BACKEND);
const scenario = findScenario(new URLSearchParams(window.location.search).get("scenario") ?? "")?.id ?? "conversation";

const mock: MockApi | undefined = backend === "mock" ? createMockApi(scenario) : undefined;
const api: NookApi = mock ?? createHttpApi(import.meta.env.VITE_NOOK_API_URL ?? window.location.origin);
const dispatcher = createDispatcher(api);

const root = document.getElementById("app");
if (root === null) throw new Error("Missing #app element");
render(mock ? <App api={api} dispatcher={dispatcher} mock={mock} /> : <App api={api} dispatcher={dispatcher} />, root);
