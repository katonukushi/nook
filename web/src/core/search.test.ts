// @vitest-environment jsdom
import { h, render } from "preact";
import { expect, it, vi } from "vitest";
import { parseSessionId, type SearchHit } from "@nook/contract";
import { useSearch, type Search } from "./search";
import { testRoot } from "../testRoot";

const HIT: SearchHit = { id: parseSessionId("3b9e2f1a-7c4d-4e8b-9a6f-1d2c3e4f5a6b"), snippet: [{ text: "zanzibar", hit: true }] };

function open(search: (query: string) => Promise<readonly SearchHit[]>): { show: (query: string, changed: unknown) => void; now: () => Search | null } {
  let latest: Search | null = null;
  const root = testRoot();
  const api = { search };
  function Field({ query, changed }: { readonly query: string; readonly changed: unknown }): null { latest = useSearch(api, query, changed); return null; }
  return { show: (query, changed) => { render(h(Field, { query, changed }), root); }, now: () => latest };
}

it("says when the search failed, instead of finding nothing", async () => {
  const field = open(() => Promise.reject(new Error("500")));
  field.show("zanzibar", 1);
  expect(field.now()).toEqual({ hits: [], state: "searching" });
  await vi.waitFor(() => { expect(field.now()).toEqual({ hits: [], state: "failed" }); });
});

it("searches again when sessions change, and keeps the old answer until then", async () => {
  let hits: readonly SearchHit[] = [];
  const field = open(() => Promise.resolve(hits));
  field.show("zanzibar", 1);
  await vi.waitFor(() => { expect(field.now()?.state).toBe("done"); });
  hits = [HIT];
  field.show("zanzibar", 2);
  expect(field.now()).toEqual({ hits: [], state: "done" });
  await vi.waitFor(() => { expect(field.now()).toEqual({ hits: [HIT], state: "done" }); });
});

it("does not ask for a single letter", () => {
  const search = vi.fn(() => Promise.resolve([]));
  const field = open(search);
  field.show(" z ", 1);
  expect(field.now()).toEqual({ hits: [], state: "done" });
  expect(search).not.toHaveBeenCalled();
});
