// `backfill --dry-run`: what a backfill would change, field by field, writing
// nothing. It runs the same extraction pass and the same ingestEvent as the
// backfill, inside one transaction that is always rolled back. Events go to the
// outbox only, so what follows in the same pass (a key read twice, OpenCode's
// kept branch, the frozen valuation) sees what a backfill would have stored.

import { loadConfig } from "./config.js";
import { loadPricing } from "./pricing.js";
import { LocalStore } from "./local-store.js";
import { extractAll } from "./extraction.js";
import { ingestEvent } from "./ingest.js";
import { orderFields } from "./archive.js";
import { EVENT_KIND, FIELD_ORDER, eventKey } from "./record.js";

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

/**
 * @returns {Promise<{ device: string, extracted: object, newKeys: string[],
 *   changed: { key: string, changes: object[] }[], unchanged: number, fieldCounts: object }>}
 */
export async function runBackfillDryRun() {
  const config = await loadConfig();
  const pricing = await loadPricing({
    modelsJsonPath: config.pricing.modelsJson,
    catalogDbPath: config.pricing.catalogDb,
    overridesPath: config.pricing.overrides,
  });
  const store = new LocalStore();

  const report = { device: config.device, extracted: {}, newKeys: [], changed: [], unchanged: 0, fieldCounts: {} };
  try {
    await store.rehearseAsync(async () => {
      store.resetCursors();
      report.extracted = await extractAll({
        store,
        config,
        full: true,
        transact: (work) => work(),
        onRead: () => {},
        onEvent: (raw, billing) => {
          const key = eventKey(raw);
          const stored = store.storedEvent(key);
          const { event } = ingestEvent({ raw, stored, pricing, billing, device: config.device });
          const changes = stored ? fieldChanges(stored, event) : [];
          const state = store.recordInOutbox(event);
          const label = `${event.harness} ${event.session_id} ${event.message_id}`;
          if (state === "new") report.newKeys.push(label);
          else if (state === "changed") report.changed.push({ key: label, changes });
          else report.unchanged++;
          for (const { field } of changes) report.fieldCounts[field] = (report.fieldCounts[field] || 0) + 1;
        },
      });
    });
  } finally {
    store.close();
  }
  return report;
}
