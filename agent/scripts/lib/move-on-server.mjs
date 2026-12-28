// The move of records to another project in Postgres (unit 0032). The sync cannot do it: it ships a changed event and
// read and adds a label with a new key, and removes none.

import { labelKey } from "../../src/record.js";

const BATCH = 500;

const EVENTS = { table: "usage_event", key: "message_id" };
const READS = { table: "usage_read", key: "call_id" };

const batches = (list) => Array.from(
  { length: Math.ceil(list.length / BATCH) },
  (element, index) => list.slice(index * BATCH, (index + 1) * BATCH));

// `records` as a relation `moved` of their keys and devices, from parameter `first` on, and the condition that matches
// it with the stored rows.
function movedRows(records, { key }, first) {
  const columns = ["harness", "session_id", key, "device"];
  const arrays = columns.map((column, index) => `$${first + index}::text[]`).join(", ");
  return {
    relation: `unnest(${arrays}) AS moved(${columns.join(", ")})`,
    matches: columns.map((column) => `stored.${column} = moved.${column}`).join(" AND "),
    params: columns.map((column) => records.map((record) => record[column])),
  };
}

// How many stored rows of `records` are under neither the source nor the target.
async function underAnotherProject(pool, kind, records, { from, to }) {
  let found = 0;
  for (const chunk of batches(records)) {
    const { relation, matches, params } = movedRows(chunk, kind, 3);
    const { rows } = await pool.query(
      `SELECT count(*)::int AS count FROM ${kind.table} stored JOIN ${relation} ON ${matches}
       WHERE stored.project IS DISTINCT FROM $1 AND stored.project IS DISTINCT FROM $2`,
      [from, to, ...params],
    );
    found += rows[0].count;
  }
  return found;
}

// How many events name one of the labels of `keys` and are not among `events`. All events in one statement, since each
// stored one is held against all of them.
async function namingBeyond(pool, keys, events) {
  const { relation, matches, params } = movedRows(events, EVENTS, 2);
  const { rows } = await pool.query(
    `SELECT count(*)::int AS count FROM usage_event stored
     WHERE stored.label_key = ANY($1) AND NOT EXISTS (SELECT 1 FROM ${relation} WHERE ${matches})`,
    [keys, ...params],
  );
  return rows[0].count;
}

// The server can differ from the store, as after an older copy of the data directory was restored or a row was changed
// by hand. Moving then would change a row of a third project, or leave an event at a label that is removed.
async function refuseDivergence(pool, { events, labels, reads }, projects) {
  const otherEvents = await underAnotherProject(pool, EVENTS, events, projects);
  const otherReads = await underAnotherProject(pool, READS, reads, projects);
  if (otherEvents || otherReads) {
    throw new Error(`the server holds ${otherEvents} event(s) and ${otherReads} read(s) of those to move under ` +
      "another project: run `harness-usage sync`, and set back a row that was changed in Postgres by hand");
  }
  const beyond = await namingBeyond(pool, labels.map(labelKey), events);
  if (beyond) {
    throw new Error(`the server holds ${beyond} event(s) under a label that would move which are not in this ` +
      "device's store: the store is behind the server");
  }
}

// The project of the stored rows of `records` that are under the source. No other column is written, so a value that
// was corrected in Postgres stays, and a row not shipped yet is not there to update.
async function refile(pool, kind, records, { from, to }) {
  for (const chunk of batches(records)) {
    const { relation, matches, params } = movedRows(chunk, kind, 3);
    await pool.query(
      `UPDATE ${kind.table} stored SET project = $2 FROM ${relation} WHERE ${matches} AND stored.project = $1`,
      [from, to, ...params],
    );
  }
}

/**
 * Move `events`, `labels` and `reads`, each as it is filed now, from project `from` to project `to`. Refuses before the
 * first write where the server does not agree with them. Each statement commits on its own, so that no sync of another
 * device waits for the whole move, and every one finds nothing to do where it has run before. The order keeps each
 * event at a stored label throughout: a moved label has a new key, so it is added under `to` first, the triggers give
 * each event that moves its label there, and the old key goes last.
 *
 * `queued` holds those of the events and reads that were not shipped. One that is not on the server is added here,
 * since the next sync ships a limited number and might not reach it. A row that is there stays as it is.
 */
export async function moveOnServer(sink, { events, labels, reads, queued }, { from, to }) {
  await refuseDivergence(sink.pool, { events, labels, reads }, { from, to });
  const refiled = (records) => records.map((record) => ({ ...record, project: to }));
  await sink.upsertLabels(refiled(labels), { previousKeys: labels.map(labelKey) });
  await refile(sink.pool, EVENTS, events, { from, to });
  await refile(sink.pool, READS, reads, { from, to });
  await sink.upsert(refiled(queued.events), { keepStored: true });
  await sink.upsertReads(refiled(queued.reads), { keepStored: true });
  for (const chunk of batches(labels.map(labelKey))) {
    await sink.pool.query("DELETE FROM usage_label WHERE label_key = ANY($1)", [chunk]);
  }
}
