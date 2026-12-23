/** Searches the conversations while you type: waits for a pause, and an old answer never replaces a newer one. */
import { useEffect, useState } from "preact/hooks";
import type { NookApi, SearchHit } from "@nook/contract";

const PAUSE_MS = 200;
/** One letter is in every conversation. */
const MIN_LENGTH = 2;
const NOTHING: readonly SearchHit[] = [];

export interface Search {
  readonly hits: readonly SearchHit[];
  /** "failed" is not "found nothing": the sidebar must say so. */
  readonly state: "searching" | "done" | "failed";
}

/** Asks again whenever `changed` is another value; the last answer stays until the new one is here. */
export function useSearch(api: Pick<NookApi, "search">, query: string, changed: unknown): Search {
  const q = query.trim();
  const [answer, setAnswer] = useState<(Search & { readonly q: string }) | null>(null);
  useEffect(() => {
    if (q.length < MIN_LENGTH) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      api.search(q).then(
        (hits) => { if (live) setAnswer({ q, hits, state: "done" }); },
        () => { if (live) setAnswer({ q, hits: NOTHING, state: "failed" }); },
      );
    }, PAUSE_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [api, q, changed]);
  if (q.length < MIN_LENGTH) return { hits: NOTHING, state: "done" };
  return answer?.q === q ? { hits: answer.hits, state: answer.state } : { hits: NOTHING, state: "searching" };
}
