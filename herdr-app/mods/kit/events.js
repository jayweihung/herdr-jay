// kit mod 1.198 (#766): the agents' event log (status changes, messages, notes, machines going offline) is gone. Its
// reader, the 關係 tab, went in 1.135 (#427), but every 2 s the log (up to 5000 events, about 700 KB) was still written
// to shared EVENTS and every page read it whole. Kept: an agent's kit note by address (辦公室, the Agents button).
// The old shared key and saved copy are cleared once when the Agents button starts (forgetLog).
import { localGet, localSet, shared, setShared } from "./common.js";

const EVENTS = "kit.events.v1", STORE = "kit.agent-events";

// address -> its note (the pane header keeps them by `machine|cwd|terminal`)
export const notesByAddr = (notes) => Object.fromEntries(Object.entries(notes ?? {}).filter(([, n]) => n?.text)
  .map(([k, n]) => [k.slice(k.lastIndexOf("|") + 1), String(n.text).split("\n")[0]]));

// the 1.197-and-older log, cleared once: shared EVENTS (and its #rev) and the copy saved for the next start
export function forgetLog() {
  if (shared(EVENTS) != null) { setShared(EVENTS, null); setShared(`${EVENTS}#rev`, null); }
  if (localGet(STORE)) localSet(STORE, "");
}
