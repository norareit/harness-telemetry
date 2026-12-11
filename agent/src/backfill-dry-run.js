// `backfill --dry-run`: what a backfill would change, field by field, writing
// nothing. It runs the same extraction pass and the same ingestEvent and
// record() as the backfill, over a throwaway copy of the store in a temporary
// directory. The installation's data directory is never opened: opening a
// store creates its directories and runs its schema migrations, which are
// writes. What follows in the same pass (a key read twice, OpenCode's kept
// branch, the frozen valuation) sees what a backfill would have stored.

import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, DATA_DIR } from "./config.js";
import { loadConfiguredPricing } from "./pricing.js";
import { LocalStore } from "./local-store.js";
import { extractAll } from "./extraction.js";
import { ingestEvent } from "./ingest.js";
import { orderFields } from "./archive.js";
import { EVENT_KIND, FIELD_ORDER, eventKey } from "./record.js";

// The write-ahead log holds the commits not yet in the main file, so the copy
// takes both. The shared-memory file is rebuilt on open.
const STORE_FILES = ["state.sqlite", "state.sqlite-wal"];

/**
 * The fields whose value differs between the stored payload and the event a
 * backfill would store, as `{ field, stored, next }` in field order, then the
 * stored payload's other keys. A key missing on one side is `undefined` there.
 */
export function fieldChanges(stored, event) {
  const next = JSON.parse(JSON.stringify(orderFields(EVENT_KIND, event)));
  const fields = [...new Set([...FIELD_ORDER, ...Object.keys(stored), ...Object.keys(next)])];
  return fields
    .filter((field) => JSON.stringify(stored[field]) !== JSON.stringify(next[field]))
    .map((field) => ({ field, stored: stored[field], next: next[field] }));
}

function copyStore(copyDir) {
  for (const name of STORE_FILES) {
    if (existsSync(join(DATA_DIR, name))) copyFileSync(join(DATA_DIR, name), join(copyDir, name));
  }
}

/**
 * Run the backfill over `store`. Returns the events extracted per source, the
 * states `record()` returned for every write, as a backfill counts them, and
 * for each key the payload it held before the pass, or null.
 */
async function rehearseBackfill({ store, config, pricing }) {
  const before = new Map();
  const operations = { new: 0, changed: 0, unchanged: 0 };
  const extracted = await extractAll({
    store,
    config,
    full: true,
    transact: (work) => work(),
    onRead: () => {},
    onEvent: (raw, billing) => {
      const key = eventKey(raw);
      const stored = store.storedEvent(key);
      if (!before.has(key)) before.set(key, stored);
      const { event } = ingestEvent({ raw, stored, pricing, billing, device: config.device });
      operations[store.record(event)]++;
    },
  });
  return { extracted, operations, before };
}

/**
 * What would differ at the end of the pass. A key read twice is compared by
 * its final payload with its initial one, not by each write, so that a value
 * that goes out and comes back is no change.
 */
export function summarize({ store, before }) {
  const newKeys = [];
  const changed = [];
  const fieldCounts = {};
  for (const [key, initial] of before) {
    const final = store.storedEvent(key);
    const label = `${final.harness} ${final.session_id} ${final.message_id}`;
    if (!initial) {
      newKeys.push(label);
      continue;
    }
    const changes = fieldChanges(initial, final);
    if (!changes.length) continue;
    changed.push({ key: label, changes });
    for (const { field } of changes) fieldCounts[field] = (fieldCounts[field] || 0) + 1;
  }
  return { newKeys, changed, fieldCounts };
}

/**
 * @returns {Promise<{ device: string, extracted: object, operations: object, newKeys: string[],
 *   changed: { key: string, changes: object[] }[], fieldCounts: object }>}
 */
export async function runBackfillDryRun() {
  const config = await loadConfig();
  const pricing = await loadConfiguredPricing(config);
  const copyDir = mkdtempSync(join(tmpdir(), "harness-usage-dry-run-"));
  try {
    copyStore(copyDir);
    const store = new LocalStore({ dataDir: copyDir });
    try {
      store.resetCursors();
      const { extracted, operations, before } = await rehearseBackfill({ store, config, pricing });
      return { device: config.device, extracted, operations, ...summarize({ store, before }) };
    } finally {
      store.close();
    }
  } finally {
    rmSync(copyDir, { recursive: true, force: true });
  }
}
