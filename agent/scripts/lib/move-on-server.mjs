// The move of records to another project in Postgres (unit 0032). The sync cannot do it: it ships a changed event and
// read and adds a label with a new key, and removes none.

import { labelKey } from "../../src/record.js";

const BATCH = 500;

const batches = (list) => Array.from(
  { length: Math.ceil(list.length / BATCH) }, (_, index) => list.slice(index * BATCH, (index + 1) * BATCH));

// The project of the stored rows of `records`, found by their key and device. No other column is written, so a value
// that was corrected in Postgres stays, and a row not shipped yet is not there to update.
async function refile(pool, { table, key }, records, to) {
  const columns = ["harness", "session_id", key, "device"];
  const arrays = columns.map((_, index) => `$${index + 2}::text[]`).join(", ");
  const matches = columns.map((column) => `stored.${column} = moved.${column}`).join(" AND ");
  for (const chunk of batches(records)) {
    await pool.query(
      `UPDATE ${table} stored SET project = $1
       FROM unnest(${arrays}) AS moved(${columns.join(", ")})
       WHERE ${matches} AND stored.project IS DISTINCT FROM $1`,
      [to, ...columns.map((column) => chunk.map((record) => record[column]))],
    );
  }
}

/**
 * Move `events`, `labels` and `reads`, each as it is filed now, to project `to`. Each statement commits on its own, so
 * that no sync of another device waits for the whole move, and every one finds nothing to do where it has run before.
 * The order keeps each event at a stored label throughout: a moved label has a new key, so it is added under `to`
 * first, the triggers give each event that moves its label there, and the old key goes last.
 */
export async function moveOnServer(sink, { events, labels, reads }, to) {
  await sink.upsertLabels(labels.map((label) => ({ ...label, project: to })));
  await refile(sink.pool, { table: "usage_event", key: "message_id" }, events, to);
  await refile(sink.pool, { table: "usage_read", key: "call_id" }, reads, to);
  for (const chunk of batches(labels.map(labelKey))) {
    await sink.pool.query("DELETE FROM usage_label WHERE label_key = ANY($1)", [chunk]);
  }
}
