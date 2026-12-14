// The home of the events stored before unit 0022: one more pass over the sources that reads every file in full and
// adds the home to the stored event, and nothing else. It is not a backfill, which would also correct token counts
// and prices.

import { extractAll } from "./extraction.js";
import { eventKey } from "./record.js";

/** Set when the pass has run to the end, or was not needed. */
export const HOMES_KEY = "units:homes-recorded";

// What a source asks of a store, answering as an empty one and keeping nothing, so that every file is read and no
// cursor moves. No stored event either: OpenCode leaves out a remainder that equals the stored one.
const EMPTY_STORE = {
  getFileCursor: () => null,
  setFileCursor: () => {},
  getKV: () => null,
  setKV: () => {},
  deleteKV: () => {},
  storedEvent: () => null,
};

/** Run the pass over `store`, in the caller's transaction. */
export async function recordEventHomes({ store, config }) {
  if (store.hasEventWithoutHome()) {
    await extractAll({
      store: EMPTY_STORE,
      config,
      full: true,
      transact: (work) => work(),
      onRead: () => {},
      onEvent: (raw) => {
        const stored = store.storedEvent(eventKey(raw));
        if (stored && !stored.home) store.record({ ...stored, home: raw.home });
      },
    });
  }
  store.setKV(HOMES_KEY, Math.floor(Date.now() / 1000));
}
