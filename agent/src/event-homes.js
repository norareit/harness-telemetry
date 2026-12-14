// The home of the events stored before unit 0022: one more pass over the sources that reads every file in full and
// adds the home to the stored event, and nothing else. It is not a backfill, which would also correct token counts
// and prices.

import { extractAll } from "./extraction.js";
import { eventKey } from "./record.js";

/** Set when the pass has run to the end, or was not needed. */
export const HOMES_KEY = "units:homes-recorded";

// What a source asks of a store, answering as an empty one and keeping nothing, so that every file is read and no
// cursor moves.
const EMPTY_STORE = {
  getFileCursor: () => null,
  setFileCursor: () => {},
  getKV: () => null,
  setKV: () => {},
  deleteKV: () => {},
};

// OpenCode leaves out a remainder that equals the stored one, and one without tokens of which none is stored. The pass
// needs every stored one, so it answers for a stored event with one that no computed remainder equals.
const UNEQUAL_EVENT = { input_tokens: -1 };

/** Run the pass over `store`, in the caller's transaction. */
export async function recordEventHomes({ store, config }) {
  if (store.hasEventWithoutHome()) {
    const homed = new Map();
    await extractAll({
      store: { ...EMPTY_STORE, storedEvent: (key) => (store.storedEvent(key) ? UNEQUAL_EVENT : null) },
      config,
      full: true,
      transact: (work) => work(),
      onRead: () => {},
      onEvent: (raw) => {
        const key = eventKey(raw);
        const stored = store.storedEvent(key);
        // The first input that holds the event gives it its home, and the user's own is read first.
        if (stored && !stored.home && !homed.has(key)) homed.set(key, { ...stored, home: raw.home });
      },
    });
    store.recordHomes([...homed.values()]);
  }
  store.setKV(HOMES_KEY, Math.floor(Date.now() / 1000));
}
