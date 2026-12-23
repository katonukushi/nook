/** Searches the conversations while you type: waits for a pause, and an old answer never replaces a newer one. */
import { useEffect, useState } from "preact/hooks";
import type { NookApi, SearchHit } from "@nook/contract";

const PAUSE_MS = 200;
/** One letter is in every conversation. */
const MIN_LENGTH = 2;
const NOTHING: readonly SearchHit[] = [];

/** Null while the answer for this query is on its way. */
export function useSearch(api: NookApi, query: string): readonly SearchHit[] | null {
  const q = query.trim();
  const [answer, setAnswer] = useState<{ readonly q: string; readonly hits: readonly SearchHit[] } | null>(null);
  useEffect(() => {
    if (q.length < MIN_LENGTH) return undefined;
    let live = true;
    const timer = setTimeout(() => {
      api.search(q).then(
        (hits) => { if (live) setAnswer({ q, hits }); },
        () => { if (live) setAnswer({ q, hits: NOTHING }); }, // The list above still works without it.
      );
    }, PAUSE_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [api, q]);
  if (q.length < MIN_LENGTH) return NOTHING;
  return answer?.q === q ? answer.hits : null;
}
