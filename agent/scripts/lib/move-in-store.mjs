// The move of records to another project in the local store (unit 0032): the outbox payload, the archive lines and
// the hash of the archived source change together, as in every repair. What is queued stays queued, and what was
// shipped is not queued again, since the server is moved on its own.

import { join } from "node:path";
import { sourceHash } from "../../src/archive.js";
import { EVENT_KIND, LABEL_KIND, READ_KIND, eventKey, labelKey, readKey } from "../../src/record.js";
import { planArchiveRewrite, writeArchiveRewrite } from "./rewrite-archive.mjs";

// Events and reads keep their keys. Every archive line of a moved key that is under the source is moved, the
// superseded ones too, by the key and not by the home, which an older line does not hold.
const KEPT_KEYS = [
  { records: "events", kind: EVENT_KIND, archive: "events", outbox: "outbox", hashes: "archived", key: eventKey },
  { records: "reads", kind: READ_KIND, archive: "reads", outbox: "outbox_read", hashes: "archived_read", key: readKey },
];

// The rewrite of one archive. Every record to move needs a line there, under the source or, after a run that stopped,
// under the target: without one, restore-archive would not bring it back under the target. An archive that is absent or
// cannot be listed has none.
function planArchive({ dataDir, directory, kind, key, records, from, to }) {
  const keys = new Set(records.map(key));
  const unseen = new Set(keys);
  const map = (line) => {
    if (line.project !== from && line.project !== to) return null;
    // The key of a label holds the project, so a line is known by the one it had under the source.
    const lineKey = key({ ...line, project: from });
    if (!keys.has(lineKey)) return null;
    unseen.delete(lineKey);
    return line.project === from ? { ...line, project: to } : null;
  };
  const dir = join(dataDir, directory);
  const rewrite = planArchiveRewrite({ dir, kind, map });
  if (unseen.size) {
    throw new Error(`${unseen.size} of the ${directory} to move have no line in ${dir}: ` +
      "the archive is incomplete or cannot be listed");
  }
  return rewrite;
}

/**
 * The writes that move `moved` (the stored `events`, `labels` and `reads` under `from`) to `to`, worked out in memory,
 * so that an archive line that cannot be parsed stops the run before anything is written.
 */
export function planStoreMove({ dataDir, moved, from, to }) {
  const rows = [];
  const archives = [];
  const refiled = (record) => ({ ...record, project: to });

  for (const { records, kind, archive, outbox, hashes, key } of KEPT_KEYS) {
    archives.push(planArchive({ dataDir, directory: archive, kind, key, records: moved[records], from, to }));
    for (const record of moved[records]) {
      const next = refiled(record);
      rows.push([`UPDATE ${outbox} SET payload = ? WHERE pk = ?`, [JSON.stringify(next), key(record)]]);
      rows.push([`UPDATE ${hashes} SET hash = ? WHERE pk = ?`, [sourceHash(kind, next), key(record)]]);
    }
  }

  // The project is part of a label's key. Its line key holds the logged project and stays, so that a trace read again
  // stores nothing. OR REPLACE: a label that is under the target already does not stop a run whose server is moved.
  archives.push(planArchive(
    { dataDir, directory: "labels", kind: LABEL_KIND, key: labelKey, records: moved.labels, from, to }));
  for (const label of moved.labels) {
    const next = refiled(label);
    rows.push(["UPDATE OR REPLACE outbox_label SET pk = ?, payload = ? WHERE pk = ?",
      [labelKey(next), JSON.stringify(next), labelKey(label)]]);
  }
  return { archives, rows };
}

/** Write a planned move: the archives first, the durable copy, then the store in one transaction. */
export function writeStoreMove(db, { archives, rows }) {
  for (const archive of archives) writeArchiveRewrite(archive);
  db.prepare("BEGIN").run();
  try {
    for (const [sql, values] of rows) db.prepare(sql).run(...values);
    db.prepare("COMMIT").run();
  } catch (error) {
    db.prepare("ROLLBACK").run();
    throw error;
  }
}
