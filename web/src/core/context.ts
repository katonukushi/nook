import { createContext } from "preact";
import { useContext } from "preact/hooks";
import type { Dispatch } from "./dispatch";

export const DispatchContext = createContext<Dispatch | null>(null);

/** The only way a component can ask the back end to do something. */
export function useDispatch(): Dispatch {
  const dispatch = useContext(DispatchContext);
  if (dispatch === null) throw new Error("useDispatch() needs a <DispatchContext.Provider> above it");
  return dispatch;
}
