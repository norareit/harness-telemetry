// Local store — the SQLite half of the pipeline: state.sqlite holds the sync
// cursors and the outbox. Rows are inserted here (idempotently, keyed by the
// canonical PK) at the same time they are appended to the JSONL archive, and
// flipped to synced=1 only on a confirmed Postgres upsert. If shipping is down
// the backlog just accumulates.
//
// The JSONL archive itself (the readable, durable history) is owned by
// archive.js; this store holds one Archive and the `archived` table that tracks
// which events' source data is already on disk.
//
// SQLite comes from the built-in node:sqlite (Node >=22.13, where it stopped
// needing --experimental-sqlite) — no native build.

import { DatabaseSync } from "node:sqlite";
import { copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "./config.js";
import {
  makeEvent, eventKey, eventDay, makeRead, readKey, readDay, makeLabel, labelKey, labelLineKey, labelDay,
  EVENT_KIND, READ_KIND, LABEL_KIND,
} from "./record.js";
import { Archive, HASH_VERSION } from "./archive.js";

// An event as the outbox holds it. One without a home is held without the field, as those stored before homes were
// recorded are, so that reading one of them again is no change and does not queue the whole event.
const eventPayload = (ordered) => JSON.stringify({ ...ordered, home: ordered.home ?? undefined });

/** How many queued events, and how many queued reads, one sync ships at most: the oldest ones. */
export const SHIP_LIMIT = 100000;

// The write-ahead log holds the commits not yet in the main file, so a copy takes both. The shared-memory file is
// rebuilt on open.
const STORE_FILES = ["state.sqlite", "state.sqlite-wal"];

/**
 * Copy the store of `dataDir` into `copyDir`, for a command that must read it and write nothing: opening a store,
 * read-only too, can create files beside it.
 */
export function copyStore(dataDir, copyDir) {
  for (const name of STORE_FILES) {
    if (existsSync(join(dataDir, name))) copyFileSync(join(dataDir, name), join(copyDir, name));
  }
}

export class LocalStore {
  constructor({ dataDir = DATA_DIR } = {}) {
    this.dataDir = dataDir;
    this.eventsDir = join(dataDir, "events");
    this.archive = new Archive({ dir: this.eventsDir, kind: EVENT_KIND });
    this.readsArchive = new Archive({ dir: join(dataDir, "reads"), kind: READ_KIND });
    this.labelsArchive = new Archive({ dir: join(dataDir, "labels"), kind: LABEL_KIND });
    this.db = new DatabaseSync(join(dataDir, "state.sqlite"));
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
    migrate(this.db);
  }

  close() {
    this.db.close();
  }

  // --- cursors: Claude Code per-file (inode, byte offset) --------------------

  getFileCursor(path) {
    return (
      this.db
        .prepare("SELECT inode, offset, size FROM cc_cursor WHERE path = ?")
        .get(path) || null
    );
  }

  setFileCursor(path, { inode, offset, size }) {
    this.db
      .prepare(
        `INSERT INTO cc_cursor (path, inode, offset, size, updated_at)
         VALUES (?, ?, ?, ?, strftime('%s','now'))
         ON CONFLICT(path) DO UPDATE SET
           inode = excluded.inode, offset = excluded.offset,
           size = excluded.size, updated_at = excluded.updated_at`,
      )
      .run(path, inode, offset, size);
  }

  // --- cursors: generic key/value (OpenCode time_updated watermark) ---------

  getKV(key) {
    const row = this.db.prepare("SELECT value FROM kv WHERE key = ?").get(key);
    return row ? row.value : null;
  }

  setKV(key, value) {
    this.db
      .prepare(
        `INSERT INTO kv (key, value) VALUES (?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      )
      .run(key, String(value));
  }

  deleteKV(key) {
    this.db.prepare("DELETE FROM kv WHERE key = ?").run(key);
  }

  resetCursors() {
    this.db.exec("DELETE FROM cc_cursor; DELETE FROM kv WHERE key LIKE 'watermark:%';");
  }

  /**
   * Run `fn` inside a single SQLite transaction.
   *
   * record() issues 2 SELECTs and up to 2 INSERTs per event. Outside a
   * transaction each of those is its own implicit transaction, and WAL fsyncs
   * every one: repricing 4,214 events cost 26.0s — ~6.2ms per event, essentially
   * all of it disk sync. Batched, the same work is milliseconds. recordScenarios()
   * already did this, which is why it upserts 29,498 rows in 110ms.
   *
   * Caveat: record() also appends to the JSONL archive, which is NOT part of the
   * transaction. A crash mid-transaction can leave an appended line whose
   * `archived` row rolled back, so the next run re-appends it. That is benign —
   * `compact-archive` removes the duplicate and Postgres upserts on the PK
   * regardless — but it is why the archive must always be read last-wins.
   */
  transaction(fn) {
    this.db.prepare("BEGIN").run();
    try {
      const out = fn();
      this.db.prepare("COMMIT").run();
      return out;
    } catch (e) {
      this.db.prepare("ROLLBACK").run();
      throw e;
    }
  }

  /**
   * Async variant, for bodies that await — notably the extraction loop, which
   * is an async generator.
   *
   * Extraction must be wrapped as a WHOLE, cursors included, not batched in
   * chunks: the generator advances per-file cursors into this same database as
   * it goes. If cursors committed independently of the events they cover, a
   * crash could leave a cursor pointing past events that were never stored, and
   * the next run would skip them permanently. Wrapping everything means a crash
   * rolls the cursor back too, and re-reading is harmless because the PK upsert
   * is idempotent.
   *
   * Holding a write transaction across the generator's file I/O is acceptable
   * here: that I/O measures ~0.5s for the full history, and this store has a
   * single writer by construction.
   */
  async transactionAsync(fn) {
    this.db.prepare("BEGIN").run();
    try {
      const out = await fn();
      this.db.prepare("COMMIT").run();
      return out;
    } catch (e) {
      this.db.prepare("ROLLBACK").run();
      throw e;
    }
  }

  // --- outbox --------------------------------------------------------------

  /**
   * The parsed outbox payload for this event key, or null. Data, not policy:
   * whether that stored valuation may be REUSED at ingest is decided by
   * valuation.js (valueAtIngest / samePricingInputs), which enforces the
   * plans/004 freeze.
   */
  storedEvent(key) {
    return this.#storedPayload("outbox", key);
  }

  #storedPayload(table, key) {
    const row = this.db.prepare(`SELECT payload FROM ${table} WHERE pk = ?`).get(key);
    if (!row) return null;
    try {
      return JSON.parse(row.payload);
    } catch {
      return null;
    }
  }

  /**
   * Record one event: upsert into the outbox and, when the SOURCE data is new
   * or changed, append to the day's JSONL archive. Returns 'new', 'changed' or
   * 'unchanged', describing the shipped payload.
   *
   * Two different questions, deliberately answered by two different hashes:
   *
   *   re-ship?    any change matters — Postgres must receive corrected costs.
   *   re-archive? only SOURCE data matters. The archive exists because Claude
   *               Code prunes transcripts after ~30 days, so its job is
   *               preserving token counts, which never change. Costs are
   *               derived and recomputable from them plus the price table.
   *
   * Hashing the whole payload for both meant a reprice appended a second line
   * per event differing only in rate metadata — 4,177 duplicate lines in a
   * single backfill, and a naive sum over the archive overcounted by 96.8%.
   * Cost fields in an archived line are therefore as-of-first-archival and may
   * be stale; Postgres is authoritative for cost.
   */
  record(partial) {
    const ev = makeEvent(partial);
    const key = eventKey(ev);
    const payload = eventPayload(this.archive.orderFields(ev));

    const prevOutbox = this.db
      .prepare("SELECT payload FROM outbox WHERE pk = ?")
      .get(key);
    const state = !prevOutbox
      ? "new"
      : prevOutbox.payload === payload
        ? "unchanged"
        : "changed";

    this.db
      .prepare(
        `INSERT INTO outbox (pk, harness, device, day, ts, payload, synced, first_seen)
         VALUES (?, ?, ?, ?, ?, ?, 0, strftime('%s','now'))
         ON CONFLICT(pk) DO UPDATE SET
           payload = excluded.payload,
           synced = CASE WHEN outbox.payload = excluded.payload THEN outbox.synced ELSE 0 END`,
      )
      .run(key, ev.harness, ev.device, eventDay(ev), ev.ts, payload);

    this.#archiveIfNew("archived", this.archive, key, ev);
    return state;
  }

  /**
   * Record the homes of stored events (unit 0022), each given as the stored event with its home. A shipped event is not
   * queued again as a whole, only its home: Postgres may hold newer values of it than this store. The line appended is
   * the archived one with the home, since a reprice changes the store and not the archive. It is appended whatever hash
   * the archive holds, one of an earlier release too, so that restore-archive brings the home back.
   */
  recordHomes(events) {
    if (!events.length) return;
    const { lastByKey } = this.archive.readAll();
    for (const event of events) this.#recordHome(makeEvent(event), lastByKey);
  }

  #recordHome(ev, archived) {
    const key = eventKey(ev);
    const { synced } = this.db.prepare("SELECT synced FROM outbox WHERE pk = ?").get(key);
    this.db.prepare("UPDATE outbox SET payload = ? WHERE pk = ?")
      .run(eventPayload(this.archive.orderFields(ev)), key);
    if (synced) this.db.prepare("INSERT INTO outbox_home (pk) VALUES (?) ON CONFLICT(pk) DO NOTHING").run(key);
    const line = { ...(archived.get(key) ?? ev), home: ev.home };
    this.archive.append(line);
    this.#stampArchived("archived", key, this.archive.sourceHash(line));
  }

  /** The homes to ship on their own, each with the key of its event. */
  unsyncedHomes() {
    // The device of the payload, which is what was shipped: the column keeps that of the first insert.
    const sql = `SELECT o.pk, o.harness, json_extract(o.payload,'$.device') AS device,
        json_extract(o.payload,'$.session_id') AS session_id, json_extract(o.payload,'$.message_id') AS message_id,
        json_extract(o.payload,'$.home') AS home
      FROM outbox_home h JOIN outbox o ON o.pk = h.pk`;
    return this.db.prepare(sql).all();
  }

  markHomesSynced(pks) {
    const stmt = this.db.prepare("DELETE FROM outbox_home WHERE pk = ?");
    this.transaction(() => {
      for (const pk of pks) stmt.run(pk);
    });
  }

  /**
   * Append the record to its archive when its SOURCE data is new or changed,
   * and stamp its hash in `table` (`archived`, one table per record kind).
   */
  #archiveIfNew(table, archive, key, record) {
    const srcHash = archive.sourceHash(record);
    const prevArchived = this.db.prepare(`SELECT hash FROM ${table} WHERE pk = ?`).get(key);

    let shouldAppend;
    if (!prevArchived) {
      shouldAppend = true;
    } else if (!prevArchived.hash.startsWith(HASH_VERSION)) {
      // Legacy full-payload hash: the event is already on disk. Re-stamp it
      // with a source hash WITHOUT appending — otherwise switching the hash
      // basis would duplicate every line a second time.
      shouldAppend = false;
    } else {
      shouldAppend = prevArchived.hash !== srcHash;
    }

    if (shouldAppend) archive.append(record);
    if (!prevArchived || prevArchived.hash !== srcHash) this.#stampArchived(table, key, srcHash);
  }

  #stampArchived(table, key, hash) {
    this.db
      .prepare(
        `INSERT INTO ${table} (pk, hash) VALUES (?, ?)
         ON CONFLICT(pk) DO UPDATE SET hash = excluded.hash`,
      )
      .run(key, hash);
  }

  // --- reads (feature 0012) ---------------------------------------------------

  /**
   * Record one read: upsert into the outbox and append to the day's file under
   * reads/ when it is new or its payload changed. A read has no derived field,
   * so what is shipped is what is archived. Returns 'new', 'changed' or
   * 'unchanged'.
   */
  recordRead(partial) {
    const read = makeRead(partial);
    const key = readKey(read);
    const payload = JSON.stringify(this.readsArchive.orderFields(read));
    const prev = this.db.prepare("SELECT payload FROM outbox_read WHERE pk = ?").get(key);
    const state = !prev ? "new" : prev.payload === payload ? "unchanged" : "changed";
    this.db
      .prepare(
        `INSERT INTO outbox_read (pk, harness, device, day, ts, payload, synced, first_seen)
         VALUES (?, ?, ?, ?, ?, ?, 0, strftime('%s','now'))
         ON CONFLICT(pk) DO UPDATE SET
           payload = excluded.payload,
           synced = CASE WHEN outbox_read.payload = excluded.payload THEN outbox_read.synced ELSE 0 END`,
      )
      .run(key, read.harness, read.device, readDay(read), read.ts, payload);
    this.#archiveIfNew("archived_read", this.readsArchive, key, read);
    return state;
  }

  /** The parsed outbox payload of the read with this key (readKey), or null. */
  storedRead(key) {
    return this.#storedPayload("outbox_read", key);
  }

  /** Whether a read with this key (readKey) is stored. */
  hasRead(key) {
    return this.db.prepare("SELECT 1 AS x FROM outbox_read WHERE pk = ?").get(key) !== undefined;
  }

  unsyncedReads(limit = SHIP_LIMIT) {
    return this.db
      .prepare("SELECT pk, payload FROM outbox_read WHERE synced = 0 ORDER BY ts LIMIT ?")
      .all(limit)
      .map((row) => ({ pk: row.pk, read: JSON.parse(row.payload) }));
  }

  markReadsSynced(pks) {
    const stmt = this.db.prepare("UPDATE outbox_read SET synced = 1, synced_at = strftime('%s','now') WHERE pk = ?");
    this.transaction(() => {
      for (const pk of pks) stmt.run(pk);
    });
  }

  // --- labels (unit 0022) -----------------------------------------------------

  /**
   * Store one label, unless its line was taken before or a label with its key is stored. A stored label never changes,
   * but by scripts/move-variants.mjs, which moves it to another project (unit 0032). A line not taken before is
   * appended to its day's file under labels/, also where it gives no label of its own: the archive then keeps it from
   * giving one later. Returns 'new' or 'unchanged'.
   */
  recordLabel(partial) {
    const label = makeLabel(partial);
    if (!this.#takeLine(label)) return "unchanged";
    this.labelsArchive.append(label);
    return this.#insertLabel(label) ? "new" : "unchanged";
  }

  // Whether the line of this label was not taken before.
  #takeLine(label) {
    const sql = "INSERT INTO outbox_label_line (line_key) VALUES (?) ON CONFLICT(line_key) DO NOTHING";
    return this.db.prepare(sql).run(labelLineKey(label)).changes === 1;
  }

  // Whether the label was inserted into the outbox.
  #insertLabel(label) {
    return this.db
      .prepare(
        `INSERT INTO outbox_label (pk, harness, device, day, ts, payload, synced, first_seen)
         VALUES (?, ?, ?, ?, ?, ?, 0, strftime('%s','now')) ON CONFLICT(pk) DO NOTHING`,
      )
      .run(labelKey(label), label.harness, label.device, labelDay(label), label.ts,
        JSON.stringify(this.labelsArchive.orderFields(label))).changes === 1;
  }

  unsyncedLabels() {
    return this.db
      .prepare("SELECT pk, payload FROM outbox_label WHERE synced = 0 ORDER BY ts")
      .all()
      .map((row) => ({ pk: row.pk, label: JSON.parse(row.payload) }));
  }

  markLabelsSynced(pks) {
    const stmt = this.db.prepare("UPDATE outbox_label SET synced = 1, synced_at = strftime('%s','now') WHERE pk = ?");
    this.transaction(() => {
      for (const pk of pks) stmt.run(pk);
    });
  }

  /** Whether a stored event has no home, as those stored before unit 0022. */
  hasEventWithoutHome() {
    const sql = "SELECT 1 AS x FROM outbox WHERE json_extract(payload,'$.home') IS NULL LIMIT 1";
    return this.db.prepare(sql).get() !== undefined;
  }

  /** The sessions with a stored event, each as the JSON array of its home, harness and session id. */
  sessionsWithUsage() {
    const sql = `SELECT DISTINCT json_extract(payload,'$.home') AS home, harness,
        json_extract(payload,'$.session_id') AS session_id FROM outbox`;
    return new Set(this.db.prepare(sql).all().map((row) => JSON.stringify([row.home, row.harness, row.session_id])));
  }

  unsynced(limit = SHIP_LIMIT) {
    return this.db
      .prepare("SELECT pk, payload FROM outbox WHERE synced = 0 ORDER BY ts LIMIT ?")
      .all(limit)
      .map((r) => ({ pk: r.pk, event: JSON.parse(r.payload) }));
  }

  markSynced(pks) {
    if (!pks.length) return;
    const stmt = this.db.prepare(
      "UPDATE outbox SET synced = 1, synced_at = strftime('%s','now') WHERE pk = ?",
    );
    const tx = this.db.prepare("BEGIN");
    tx.run();
    try {
      for (const pk of pks) stmt.run(pk);
      this.db.prepare("COMMIT").run();
    } catch (e) {
      this.db.prepare("ROLLBACK").run();
      throw e;
    }
  }

  // --- scenarios (derived; see plans/002) ----------------------------------

  /** Every stored event, for repricing / `compare`. */
  *allEvents() {
    for (const r of this.db.prepare("SELECT payload FROM outbox ORDER BY ts").all()) {
      yield JSON.parse(r.payload);
    }
  }

  /**
   * Upsert derived scenario rows. A changed cost (reprice, or a models.json
   * update) clears `synced` so the row re-ships; an unchanged one is left
   * alone so re-runs stay cheap.
   */
  recordScenarios(rows) {
    const stmt = this.db.prepare(
      `INSERT INTO outbox_scenario (pk, scenario, payload, synced)
       VALUES (?, ?, ?, 0)
       ON CONFLICT(pk, scenario) DO UPDATE SET
         payload = excluded.payload,
         synced = CASE WHEN outbox_scenario.payload = excluded.payload
                       THEN outbox_scenario.synced ELSE 0 END`,
    );
    this.db.prepare("BEGIN").run();
    try {
      for (const row of rows) {
        const pk = `${row.harness}${row.session_id}${row.message_id}`;
        stmt.run(pk, row.scenario, JSON.stringify(row));
      }
      this.db.prepare("COMMIT").run();
    } catch (e) {
      this.db.prepare("ROLLBACK").run();
      throw e;
    }
  }

  unsyncedScenarios(limit = 200000) {
    return this.db
      .prepare(
        "SELECT pk, scenario, payload FROM outbox_scenario WHERE synced = 0 LIMIT ?",
      )
      .all(limit)
      .map((r) => ({ pk: r.pk, scenario: r.scenario, row: JSON.parse(r.payload) }));
  }

  markScenariosSynced(pairs) {
    if (!pairs.length) return;
    const stmt = this.db.prepare(
      "UPDATE outbox_scenario SET synced = 1 WHERE pk = ? AND scenario = ?",
    );
    this.db.prepare("BEGIN").run();
    try {
      for (const { pk, scenario } of pairs) stmt.run(pk, scenario);
      this.db.prepare("COMMIT").run();
    } catch (e) {
      this.db.prepare("ROLLBACK").run();
      throw e;
    }
  }

  /**
   * Predicate `(event, scenario) => boolean`: has this pair already been priced?
   *
   * Loaded once into memory (tens of thousands of short keys) so the scenario
   * pass is a cheap set lookup rather than a query per pair. Returned as a
   * closure so callers cannot construct outbox keys themselves — see
   * scenarioRows().
   */
  existingScenarioPairs() {
    const seen = new Set();
    for (const r of this.db
      .prepare("SELECT pk, scenario FROM outbox_scenario")
      .all()) {
      seen.add(`${r.pk} ${r.scenario}`);
    }
    return (ev, scenario) => seen.has(`${eventKey(ev)} ${scenario}`);
  }

  /**
   * Drop every stored row for one scenario, so the next sync reprices it from
   * scratch. The escape hatch for `reprice --scenario`: under the plans/004
   * freeze a scenario row is otherwise kept forever once written.
   */
  dropScenario(scenario) {
    const r = this.db
      .prepare("DELETE FROM outbox_scenario WHERE scenario = ?")
      .run(scenario);
    return r.changes;
  }

  /**
   * Drop every scenario row for the given event keys, so the next scenario pass
   * regenerates them with a fresh (honest) priced_at.
   *
   * The counterpart to the plan-004 freeze for scenarios: a scenario pair is
   * kept forever once written (existingScenarioPairs skips it), which is right
   * until the event's own token counts change under it — OpenCode re-reads and
   * self-corrects its watermark boundary row. When that happens sync.js has
   * already decided the event's pricing inputs moved (valueAtIngest did not
   * reuse the stored valuation); this drops the now-stale counterfactuals keyed off the same event so
   * they cannot compare a corrected actual against an uncorrected alternative
   * (review finding C1). Keys are event keys (eventKey), which ARE the scenario
   * outbox pk.
   */
  dropScenariosFor(keys) {
    if (!keys.length) return 0;
    const stmt = this.db.prepare("DELETE FROM outbox_scenario WHERE pk = ?");
    let n = 0;
    this.transaction(() => {
      for (const k of keys) n += stmt.run(k).changes;
    });
    return n;
  }

  /** Drop locally-queued rows for scenarios no longer configured. */
  pruneScenarios(keep) {
    const rows = this.db
      .prepare("SELECT DISTINCT scenario FROM outbox_scenario")
      .all()
      .map((r) => r.scenario);
    const stale = rows.filter((s) => !keep.includes(s));
    for (const s of stale) {
      this.db.prepare("DELETE FROM outbox_scenario WHERE scenario = ?").run(s);
    }
    return stale;
  }

  /**
   * Rewrite the JSONL archives keeping only the last line per event, read and
   * label. The event counts are at the top level, the others under `reads` and
   * `labels`.
   */
  compactArchive() {
    return { ...this.archive.compact(), reads: this.readsArchive.compact(), labels: this.labelsArchive.compact() };
  }

  /**
   * Reload the JSONL archive into the outbox — the recovery path for a lost or
   * corrupted state.sqlite.
   *
   * `backfill` cannot do this: it resets cursors and re-reads the HARNESSES,
   * which no longer hold anything past their own retention (Claude Code prunes
   * transcripts after ~30 days). The archive is the only durable record beyond
   * that window, and until this existed nothing could read it back in — while
   * the README promised precisely this recovery.
   *
   * Existing outbox rows are NEVER overwritten. Live state is newer than the
   * archive by construction: archived lines carry pricing as of FIRST archival
   * and are not re-appended when only derived fields change (see record()), so
   * an archived cost may be stale where the outbox one is current.
   *
   * The `archived` hash is stamped alongside each restored row, so the next
   * sync recognises those lines as already on disk instead of appending a
   * duplicate copy of the entire history.
   */
  importArchive() {
    const { lastByKey, unreadable, files } = this.archive.readAll();

    let restored = 0;
    let present = 0;
    this.transaction(() => {
      const has = this.db.prepare("SELECT 1 AS x FROM outbox WHERE pk = ?");
      const ins = this.db.prepare(
        `INSERT INTO outbox (pk, harness, device, day, ts, payload, synced, first_seen)
         VALUES (?, ?, ?, ?, ?, ?, 0, strftime('%s','now'))
         ON CONFLICT(pk) DO NOTHING`,
      );
      const arch = this.db.prepare(
        `INSERT INTO archived (pk, hash) VALUES (?, ?)
         ON CONFLICT(pk) DO UPDATE SET hash = excluded.hash`,
      );
      for (const [key, ev] of lastByKey) {
        if (has.get(key)) {
          present++;
          continue;
        }
        ins.run(
          key,
          ev.harness,
          ev.device,
          eventDay(ev),
          ev.ts,
          eventPayload(this.archive.orderFields(ev)),
        );
        arch.run(key, this.archive.sourceHash(ev));
        restored++;
      }
    });

    const others = { reads: this.#importReads(), labels: this.#importLabels() };
    return { files, events: lastByKey.size, restored, present, unreadable, ...others };
  }

  // The labels of labels/, restored like the events.
  #importLabels() {
    const { lastByKey, unreadable, files } = this.labelsArchive.readAll();
    let restored = 0;
    this.transaction(() => {
      for (const label of lastByKey.values()) {
        // A line taken already gave its label, which may be under another project than the archived one.
        if (this.#takeLine(label) && this.#insertLabel(label)) restored++;
      }
    });
    const labels = new Set([...lastByKey.values()].map(labelKey)).size;
    return { files, labels, restored, present: labels - restored, unreadable };
  }

  // The reads of reads/, restored like the events: an existing row is never
  // overwritten, and the archive hash is stamped with each restored one.
  #importReads() {
    const { lastByKey, unreadable, files } = this.readsArchive.readAll();
    let restored = 0;
    let present = 0;
    this.transaction(() => {
      const ins = this.db.prepare(
        `INSERT INTO outbox_read (pk, harness, device, day, ts, payload, synced, first_seen)
         VALUES (?, ?, ?, ?, ?, ?, 0, strftime('%s','now')) ON CONFLICT(pk) DO NOTHING`,
      );
      const arch = this.db.prepare(
        `INSERT INTO archived_read (pk, hash) VALUES (?, ?) ON CONFLICT(pk) DO UPDATE SET hash = excluded.hash`,
      );
      for (const [key, read] of lastByKey) {
        if (this.hasRead(key)) {
          present++;
          continue;
        }
        ins.run(key, read.harness, read.device, readDay(read), read.ts,
          JSON.stringify(this.readsArchive.orderFields(read)));
        arch.run(key, this.readsArchive.sourceHash(read));
        restored++;
      }
    });
    return { files, reads: lastByKey.size, restored, present, unreadable };
  }

  /**
   * Distinct `project` values with their event counts, for doctor's
   * "projects are repo roots" check (plans/008). Nulls are folded in as a row
   * with project === null.
   */
  distinctProjects() {
    return this.db
      .prepare(
        `SELECT json_extract(payload,'$.project') AS project, COUNT(*) AS events
         FROM outbox GROUP BY 1`,
      )
      .all();
  }

  // --- reporting -----------------------------------------------------------

  summary() {
    const totals = this.db
      .prepare(
        `SELECT
           harness,
           COUNT(*) AS events,
           SUM(synced = 0) AS unsynced,
           MIN(ts) AS first_ts,
           MAX(ts) AS last_ts
         FROM outbox GROUP BY harness ORDER BY harness`,
      )
      .all();

    const agg = (sqlExpr) =>
      this.db.prepare(`SELECT ${sqlExpr} AS v FROM outbox`).get().v || 0;

    const byModel = this.db
      .prepare(
        `SELECT
           json_extract(payload,'$.provider') AS provider,
           json_extract(payload,'$.model') AS model,
           COUNT(*) AS events,
           ROUND(SUM(json_extract(payload,'$.cost_usd')), 4) AS cost_usd,
           SUM(json_extract(payload,'$.input_tokens')
             + json_extract(payload,'$.output_tokens')
             + json_extract(payload,'$.reasoning_tokens')
             + json_extract(payload,'$.cache_read_tokens')
             + json_extract(payload,'$.cache_write_5m_tokens')
             + json_extract(payload,'$.cache_write_1h_tokens')) AS tokens
         FROM outbox GROUP BY provider, model ORDER BY cost_usd DESC`,
      )
      .all();

    return {
      totals,
      totalEvents: agg("COUNT(*)"),
      totalUnsynced: agg("SUM(synced = 0)"),
      totalCost: this.db
        .prepare(
          "SELECT ROUND(SUM(json_extract(payload,'$.cost_usd')), 4) AS v FROM outbox",
        )
        .get().v || 0,
      byModel,
    };
  }
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS cc_cursor (
      path       TEXT PRIMARY KEY,
      inode      INTEGER NOT NULL,
      offset     INTEGER NOT NULL,
      size       INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS kv (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS outbox (
      pk         TEXT PRIMARY KEY,
      harness    TEXT NOT NULL,
      device     TEXT NOT NULL,
      day        TEXT NOT NULL,
      ts         TEXT NOT NULL,
      payload    TEXT NOT NULL,
      synced     INTEGER NOT NULL DEFAULT 0,
      first_seen INTEGER NOT NULL,
      synced_at  INTEGER
    );
    CREATE INDEX IF NOT EXISTS outbox_unsynced ON outbox (synced, ts);
    CREATE TABLE IF NOT EXISTS archived (
      pk   TEXT PRIMARY KEY,
      hash TEXT NOT NULL
    );
    -- Counterfactual scenario costs (plans/002). Unlike events these are
    -- DERIVED — recomputable at any time from the events plus the price table —
    -- so they are not written to the JSONL archive, only queued for shipping.
    CREATE TABLE IF NOT EXISTS outbox_scenario (
      pk        TEXT NOT NULL,
      scenario  TEXT NOT NULL,
      payload   TEXT NOT NULL,
      synced    INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (pk, scenario)
    );
    CREATE INDEX IF NOT EXISTS outbox_scenario_unsynced
      ON outbox_scenario (synced);
    -- Reads (feature 0012), beside the events they come from.
    CREATE TABLE IF NOT EXISTS outbox_read (
      pk         TEXT PRIMARY KEY,
      harness    TEXT NOT NULL,
      device     TEXT NOT NULL,
      day        TEXT NOT NULL,
      ts         TEXT NOT NULL,
      payload    TEXT NOT NULL,
      synced     INTEGER NOT NULL DEFAULT 0,
      first_seen INTEGER NOT NULL,
      synced_at  INTEGER
    );
    CREATE INDEX IF NOT EXISTS outbox_read_unsynced ON outbox_read (synced, ts);
    CREATE TABLE IF NOT EXISTS archived_read (
      pk   TEXT PRIMARY KEY,
      hash TEXT NOT NULL
    );
    -- Labels (unit 0022). A stored one changes by scripts/move-variants.mjs alone, so they need no table of archive
    -- hashes.
    CREATE TABLE IF NOT EXISTS outbox_label (
      pk         TEXT PRIMARY KEY,
      harness    TEXT NOT NULL,
      device     TEXT NOT NULL,
      day        TEXT NOT NULL,
      ts         TEXT NOT NULL,
      payload    TEXT NOT NULL,
      synced     INTEGER NOT NULL DEFAULT 0,
      first_seen INTEGER NOT NULL,
      synced_at  INTEGER
    );
    -- The trace lines taken, several of which may give the label of one key.
    CREATE TABLE IF NOT EXISTS outbox_label_line (
      line_key TEXT PRIMARY KEY
    );
    -- Shipped events whose home was recorded afterwards, to be shipped alone (unit 0022).
    CREATE TABLE IF NOT EXISTS outbox_home (
      pk TEXT PRIMARY KEY
    );
    CREATE INDEX IF NOT EXISTS outbox_label_unsynced ON outbox_label (synced, ts);
  `);
}
