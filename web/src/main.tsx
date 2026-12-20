import { render } from "preact";
import "@fontsource-variable/inter";
import "@fontsource/roboto-mono/400.css";
import "./styles/tokens.css";
import "./styles/base.css";
import { createHttpApi } from "./api/http";
import { createMockApi, findScenario, type MockApi } from "./api/mock";
import type { NookApi } from "./api/contract";
import { App } from "./app/app";
import { createDispatcher } from "./core/dispatch";

// VITE_NOOK_API_URL set: talk to the local nook server. Unset: the mock back end
// (always the case for the Cloudflare preview).
const serverUrl = import.meta.env.VITE_NOOK_API_URL;
const scenario = findScenario(new URLSearchParams(window.location.search).get("scenario") ?? "")?.id ?? "conversation";

const mock: MockApi | undefined = serverUrl ? undefined : createMockApi(scenario);
const api: NookApi = mock ?? createHttpApi(serverUrl ?? window.location.origin);
const dispatcher = createDispatcher(api);

const root = document.getElementById("app");
if (root === null) throw new Error("Missing #app element");
render(mock ? <App api={api} dispatcher={dispatcher} mock={mock} /> : <App api={api} dispatcher={dispatcher} />, root);
