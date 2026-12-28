// What the repair scripts share to rewrite an archive (events/, reads/, labels/) in place, by the kind of record it
// holds: the plan of the rewrite, worked out in memory, and its writing.

import { readdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { HASH_VERSION, orderFields } from "../../src/archive.js";

/**
 * How many hashes of `table` (`archived`, one table per record kind) are of an earlier form. Such a record is on disk
 * already under the old hash, and rewriting it would take the "re-stamp without appending" branch away from the store
 * and duplicate the archive, so a script refuses to write while there is one.
 */
export function legacyHashes(db, table) {
  const sql = `SELECT count(*) AS count FROM ${table} WHERE hash NOT LIKE ?`;
  return db.prepare(sql).get(`${HASH_VERSION}%`).count;
}

function parseLine(line, where) {
  try {
    return JSON.parse(line);
  } catch (error) {
    throw new Error(`cannot parse the archive line ${where}: ${error.message}`);
  }
}

// An archive that is not there is empty. One that cannot be listed stops the run: taken as empty, it would keep its
// lines as they are while the store and the server move.
function shardNames(dir) {
  try {
    return readdirSync(dir).filter((name) => name.endsWith(".jsonl"));
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
}

/**
 * The lines of the archive in `dir` that `map(record)` changes, and each file that holds one with its new content.
 * `map` returns the new record, or null/undefined to leave the line alone. Nothing is written.
 *
 * @returns {{ lines:number, files:{ path:string, content:string }[] }}
 */
export function planArchiveRewrite({ dir, kind, map }) {
  let lines = 0;
  const files = [];
  for (const name of shardNames(dir)) {
    const path = join(dir, name);
    let hits = 0;
    const out = readFileSync(path, "utf8")
      .split("\n")
      .map((line, index) => {
        if (!line.trim()) return line;
        const next = map(parseLine(line, `${path}:${index + 1}`));
        if (!next) return line;
        hits++;
        return JSON.stringify(orderFields(kind, next));
      });
    if (hits) {
      lines += hits;
      files.push({ path, content: out.join("\n") });
    }
  }
  return { lines, files };
}

/** Write a planned rewrite, each file via a temp file so that a torn write cannot truncate a day. */
export function writeArchiveRewrite({ files }) {
  for (const { path, content } of files) {
    writeFileSync(`${path}.tmp`, content);
    renameSync(`${path}.tmp`, path);
  }
}
