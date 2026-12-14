// OpenCode source — reads ~/.local/share/opencode/opencode.db (SQLite), and the
// same file under each extra home (plans/018).
//
// Opened READ-ONLY (`{ readOnly: true }`); SQLite readers do not block writers,
// so this is safe against a running OpenCode (verified against the live DB, 984
// messages, no locking issue).
//
// One row per assistant message; no dedupe needed. A 1.x session's per-message
// token sums reconcile exactly with its rollup columns. A 2.x session's do not
// always: OpenCode 2.4.5 adds the usage of a session's title, a compaction's
// summary and a generation request to the rollup and to no message. The source
// records that as one further event per session, the remainder: the rollup less
// the sum of the session's messages (bug 0014, sources/opencode-remainder.js).
//
// A database has a 1.x part, a 2.x part, or both (plans/025):
//
//   1.x (1.19.6): message(id, session_id, time_created, time_updated, data)
//                 session(id, directory, parent_id, workspace_id, tokens_*, ...)
//                 workspace(id, branch, ...)
//     `data` holds role/tokens/model (providerID, modelID) but NOT id/sessionID,
//     which are columns. 1.19.6 ALSO has an empty `session_message` whose
//     foreign key is on `session`, so that table alone does not mean 2.x.
//   2.x (2.4.2):  session_message(id, session_id, type, seq, time_created,
//                                 time_updated, data)
//                 session_v2(id, directory, parent_id, workspace_id, tokens_*, ...)
//     The role is the `type` column; `data` has no role, and the model is
//     data.model.{providerID, id, variant}. `workspace` is replaced by a table
//     without `branch`, so a branch is read only where 1.x's column exists.
//
// OpenCode 2 converts a 1.x database in the background and leaves the 1.x
// tables untouched. A converted message keeps its id, session id and
// time_updated, but 2.4.2 moves time.completed by 1 ms and stores compaction
// calls with no tokens at all. So a 2.x row whose id is also in `message` is
// skipped: converted messages are read from 1.x only, and would otherwise be
// re-recorded as `changed` (or lose their usage).
//
// tokens: { input, output, reasoning, cache:{read,write} } in both versions.
// Reasoning: for OpenCode/OpenAI it is a SEPARATE counter (verified: total ==
// input + output + reasoning + cache_read for 435 messages, and 0 the other
// way). We keep output_tokens exclusive of it and let pricing.js add it back at
// the output rate.
//
// Resume: a `time_updated` watermark per part. We re-read the boundary (>=)
// each run and rely on the idempotent PK upsert, so edited/streamed rows
// self-correct.

import { DatabaseSync } from "node:sqlite";
import { expandHome } from "../config.js";
import { databaseInHome, homeOf, inputsFor, wellFormed, wellFormedRead } from "../homes.js";
import { projectRootOf } from "../project.js";
import { eventKey, tokenCount } from "../record.js";
import { relativePath, rootOf } from "../reads-path.js";
import { classifyReadPart } from "./opencode-reads.js";
import { COUNTERS, emptySums, withEvent, remainderMessageId, remainderOf, toRecord } from "./opencode-remainder.js";

const HARNESS = "opencode";
// The 1.x keys are the original ones, so nothing is re-read after an upgrade.
const WATERMARK_KEY = { v1: "watermark:opencode:time_updated", v2: "watermark:opencode-v2:time_updated" };
// The read parts have a watermark of their own, as a part is updated after its message.
const READ_WATERMARK_KEY = {
  v1: "watermark:opencode-reads:time_updated",
  v2: "watermark:opencode-reads-v2:time_updated",
};

/**
 * Which parts a database has, plus the two optional tables. Only ordinary
 * tables count: a view of one of these names could hide an arbitrarily
 * expensive query behind a plain SELECT.
 *
 * @returns {{v1: boolean, v2: boolean, branch: boolean, kv: boolean}}
 */
export function schemaOf(db) {
  const tables = new Set(
    db
      .prepare(
        `SELECT name FROM sqlite_master
         WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%'
           AND name IN ('message', 'session', 'workspace', 'session_v2', 'session_message', 'kv')`,
      )
      .all()
      .map((r) => r.name),
  );
  const branch =
    tables.has("workspace") &&
    db.prepare("SELECT 1 FROM pragma_table_info('workspace') WHERE name = 'branch'").get() !== undefined;
  return {
    v1: tables.has("message") && tables.has("session"),
    v2: tables.has("session_v2") && tables.has("session_message"),
    branch,
    kv: tables.has("kv"),
  };
}

const NOT_OPENCODE =
  "not an OpenCode database: needs message and session, or session_v2 and session_message, as tables";

// What extraction reads, per part.
function messageQuery(part, schema) {
  if (part === "v1") {
    return `SELECT
       m.id           AS message_id,
       m.session_id   AS session_id,
       m.time_updated AS time_updated,
       m.data         AS data,
       s.directory    AS session_dir,
       s.parent_id    AS parent_id,
       ${schema.branch ? "w.branch" : "NULL"} AS branch
     FROM message m
     JOIN session s ON s.id = m.session_id
     ${schema.branch ? "LEFT JOIN workspace w ON w.id = s.workspace_id" : ""}
     WHERE m.time_updated >= ?
     ORDER BY m.time_updated ASC`;
  }
  return `SELECT
     m.id           AS message_id,
     m.session_id   AS session_id,
     m.time_updated AS time_updated,
     m.data         AS data,
     s.directory    AS session_dir,
     s.parent_id    AS parent_id,
     NULL           AS branch
   FROM session_message m
   JOIN session_v2 s ON s.id = m.session_id
   WHERE m.type = 'assistant' AND m.time_updated >= ?
     ${schema.v1 ? "AND NOT EXISTS (SELECT 1 FROM message o WHERE o.id = m.id)" : ""}
   ORDER BY m.time_updated ASC`;
}

// The same rows from a home's database (plans/018), where a column may hold
// anything: SQLite does not enforce column types. A row is kept only when its
// key columns are text and its time is an integer JavaScript can represent —
// node:sqlite throws on a larger one, and it does so while fetching, before any
// check on our side could look at the row. The optional columns are passed on
// when they are text and read as NULL otherwise.
function homeMessageQuery(part, schema) {
  return `SELECT
     message_id, session_id, time_updated, data,
     CASE WHEN typeof(session_dir) = 'text' THEN session_dir END AS session_dir,
     CASE WHEN typeof(parent_id)   = 'text' THEN parent_id   END AS parent_id,
     CASE WHEN typeof(branch)      = 'text' THEN branch      END AS branch
   FROM (${messageQuery(part, schema)})
   WHERE typeof(message_id) = 'text'
     AND typeof(session_id) = 'text'
     AND typeof(data) = 'text'
     AND typeof(time_updated) = 'integer'
     AND time_updated BETWEEN 0 AND ${Number.MAX_SAFE_INTEGER}
   ORDER BY time_updated ASC`;
}

// The role of a run is fixed by its first assistant message, over both parts,
// by time_created and then id: a later message of another agent, as
// `compaction`, does not change it. The query is the same for a home, where
// `data` may be anything, so it keeps only rows it can read.
const ROLE_ROW_GUARD = `typeof(id) = 'text' AND typeof(session_id) = 'text' AND typeof(data) = 'text'
  AND typeof(time_created) = 'integer' AND time_created BETWEEN 0 AND ${Number.MAX_SAFE_INTEGER} AND json_valid(data)`;
// The field when it is text, else NULL, so that no value reaches JavaScript that cannot be read.
const textOf = (field) =>
  `CASE WHEN json_type(data, '$.${field}') = 'text' THEN json_extract(data, '$.${field}') END`;
const ROLE_QUERIES = {
  v1: `SELECT session_id, id, time_created, ${textOf("agent")} AS agent, ${textOf("mode")} AS mode
       FROM message
       WHERE ${ROLE_ROW_GUARD} AND CASE WHEN json_valid(data) THEN json_extract(data, '$.role') END = 'assistant'`,
  v2: `SELECT session_id, id, time_created, ${textOf("agent")} AS agent, ${textOf("mode")} AS mode
       FROM session_message
       WHERE type = 'assistant' AND ${ROLE_ROW_GUARD}`,
};

/** The role of each session of a database, as a Map from session id. */
export function rolesOf(db, schema) {
  const first = new Map();
  for (const part of partsOf(schema)) {
    for (const row of db.prepare(ROLE_QUERIES[part]).all()) {
      const kept = first.get(row.session_id);
      const keptFirst =
        kept && (kept.time_created < row.time_created || (kept.time_created === row.time_created && kept.id < row.id));
      if (keptFirst) continue;
      first.set(row.session_id, row);
    }
  }
  const textOnly = (value) => (typeof value === "string" && value ? value : null);
  return new Map([...first].map(([session, row]) => [session, textOnly(row.agent) ?? textOnly(row.mode)]));
}

// A `session_v2` row, kept only where node:sqlite can hand it over and it can be used: SQLite does not enforce column
// types, and node:sqlite throws on an integer beyond what JavaScript represents while it fetches the row. `directory`,
// `parent_id` and `model` are passed on when they are text and read as NULL otherwise. The one guard serves the
// device's database and a home's.
const ROLLUP_COLUMNS = Object.keys(COUNTERS);
const integerWithin = (column, low) =>
  `typeof(${column}) = 'integer' AND ${column} BETWEEN ${low} AND ${Number.MAX_SAFE_INTEGER}`;
const SESSION_V2_GUARD = `typeof(id) = 'text'
  AND ${integerWithin("time_created", 0)}
  ${ROLLUP_COLUMNS.map((column) => `AND ${integerWithin(column, -Number.MAX_SAFE_INTEGER)}`).join("\n  ")}`;
const SESSION_V2_QUERY = `SELECT id, time_created, ${ROLLUP_COLUMNS.join(", ")},
    CASE WHEN typeof(directory) = 'text' THEN directory END AS directory,
    CASE WHEN typeof(parent_id) = 'text' THEN parent_id END AS parent_id,
    CASE WHEN typeof(model) = 'text' THEN model END AS model
  FROM session_v2 WHERE ${SESSION_V2_GUARD}`;
const UNREADABLE_SESSIONS_QUERY = `SELECT CAST(id AS TEXT) AS id FROM session_v2 WHERE NOT (${SESSION_V2_GUARD})`;

/**
 * Runs `work` in one read transaction, so that every query of it reads one state of the database while OpenCode
 * writes. Never nested.
 */
function inOneState(db, work) {
  db.exec("BEGIN");
  try {
    return work();
  } finally {
    db.exec("ROLLBACK");
  }
}

/**
 * Per part, a Map from session id to the token sums of the events extraction makes of that part's message rows: the
 * rows of `messageQuery`, or for a home of `homeMessageQuery` and only the well-formed events, each through `toEvent`.
 * A field counts as `tokenCount` stores it, so the sums are those of the events recorded. The raw material of the
 * extractor's remainders and of `doctor`.
 */
function messageSums(db, schema, roles, { home = false } = {}) {
  const sums = { v1: new Map(), v2: new Map() };
  for (const part of partsOf(schema)) {
    const query = home ? homeMessageQuery(part, schema) : messageQuery(part, schema);
    for (const row of db.prepare(query).all(0)) {
      const event = toEvent(row, part, roles);
      if (!event || (home && !wellFormed(event))) continue;
      const counted = Object.fromEntries(Object.keys(emptySums()).map((field) => [field, tokenCount(event[field])]));
      sums[part].set(row.session_id, withEvent(sums[part].get(row.session_id) ?? emptySums(), counted));
    }
  }
  return sums;
}

/**
 * For each readable `session_v2` row: `{ row, sums, remainder }`, the sums of its messages over both parts, as a
 * converted session is extracted from both, and the rollup less them, null where they exceed it. Makes no
 * transaction of its own.
 */
function sessionRemainders(db, sums) {
  return db.prepare(SESSION_V2_QUERY).all().map((row) => {
    const messages = ["v1", "v2"].reduce(
      (total, part) => withEvent(total, sums[part].get(row.id) ?? emptySums()),
      emptySums(),
    );
    return { row, sums: messages, remainder: remainderOf(row, messages) };
  });
}

// The model of a remainder: the session's own, read by the rule of a 2.x message, else the latest assistant message
// that names one, else none.
function remainderModelOf(db, session) {
  const own = modelOf({ model: parseJson(session.model) }, "v2");
  if (own.model) return own;
  const rows = db
    .prepare(
      `SELECT data FROM session_message
       WHERE session_id = ? AND type = 'assistant' AND typeof(data) = 'text' ORDER BY seq DESC`,
    )
    .all(session.id);
  for (const { data } of rows) {
    const parsed = parseJson(data);
    if (!parsed || typeof parsed !== "object") continue;
    const found = modelOf(parsed, "v2");
    if (found.model) return found;
  }
  return { provider: null, model: null };
}

function remainderEvent({ row, remainder }, roles, { provider, model }) {
  return {
    harness: HARNESS,
    session_id: row.id,
    message_id: remainderMessageId(row.id),
    ts: row.time_created,
    provider,
    model,
    agent: null,
    // Raw working directory, as for a message; the extractor resolves it.
    project: row.directory,
    git_branch: null,
    is_sidechain: Boolean(row.parent_id),
    run: row.id,
    role: roles.get(row.id) ?? null,
    ...(remainder ?? emptySums()),
  };
}

/**
 * The remainder event of every readable `session_v2` session, all 0 where the messages exceed the rollup, whose
 * stored event is then brought to zero. For a home only the well-formed ones. Reads in one state of the database. A
 * database without a 2.x part has none.
 */
export function remainderEvents(db, schema, roles, { home = false } = {}) {
  if (!schema.v2) return [];
  return inOneState(db, () => {
    const events = sessionRemainders(db, messageSums(db, schema, roles, { home })).map((entry) =>
      remainderEvent(entry, roles, remainderModelOf(db, entry.row)),
    );
    return home ? events.filter(wellFormed) : events;
  });
}

// The parts of the read tool (feature 0012), 1.x in `part` and 2.x in
// `session_part`. A row is kept only when it can be read: `data` is text and
// valid JSON, the key columns are text and the time an integer JavaScript can
// represent. The CASE keeps json_extract away from a `data` that is not JSON.
const READ_PART_GUARD = `typeof(session_id) = 'text' AND typeof(data) = 'text'
  AND typeof(time_updated) = 'integer' AND time_updated BETWEEN 0 AND ${Number.MAX_SAFE_INTEGER}`;
const jsonOf = (column, path) => `CASE WHEN json_valid(${column}) THEN json_extract(${column}, '${path}') END`;

// `ofCall` narrows a 1.x query to the parts of one call, with the session and the call id as parameters.
function readPartQuery(part, { ofCall = false } = {}) {
  if (part === "v1") {
    return `SELECT p.id AS part_id, p.session_id AS session_id, p.time_updated AS time_updated, p.data AS data,
        CASE WHEN typeof(s.directory) = 'text' THEN s.directory END AS session_dir
      FROM part p JOIN session s ON s.id = p.session_id
      WHERE p.time_updated >= ? AND typeof(p.id) = 'text'
        AND ${READ_PART_GUARD.replaceAll(/\b(session_id|data|time_updated)\b/g, "p.$1")}
        AND ${jsonOf("p.data", "$.type")} = 'tool' AND ${jsonOf("p.data", "$.tool")} = 'read'
        ${ofCall ? `AND p.session_id = ? AND ${jsonOf("p.data", "$.callID")} = ?` : ""}
      ORDER BY p.time_updated ASC`;
  }
  // A converted database keeps the 1.x parts: readCalls leaves out a 2.x copy whose 1.x copy is a usable read.
  return `SELECT sp.call_id AS call_id, sp.session_id AS session_id, sp.time_updated AS time_updated, sp.data AS data,
      CASE WHEN typeof(s.directory) = 'text' THEN s.directory END AS session_dir
    FROM session_part sp JOIN session_v2 s ON s.id = sp.session_id
    WHERE sp.time_updated >= ? AND sp.type = 'tool' AND typeof(sp.call_id) = 'text'
      AND ${READ_PART_GUARD.replaceAll(/\b(session_id|data|time_updated)\b/g, "sp.$1")}
      AND ${jsonOf("sp.data", "$.name")} = 'read'
    ORDER BY sp.time_updated ASC`;
}

// The tables of the parts that this database has, per part.
function readPartTables(db) {
  const tables = new Set(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('part', 'session_part')")
      .all()
      .map((row) => row.name),
  );
  return { v1: tables.has("part"), v2: tables.has("session_part") };
}

/**
 * The read calls of a database with `time_updated >= since[part]` as
 * `{ part, row, read, outcome, callId }`: `read` is the call as `classifyReadPart`
 * gives it, null for a part that is not a completed read. Rows that cannot be
 * parsed are left out. The raw material of the extractor and of `doctor`.
 *
 * A converted database keeps its 1.x parts, and a 2.x part of a call whose 1.x
 * part is stored is left out, so that a call is one read. `isStored(call)` says
 * whether a 1.x call is stored, by the rules of the caller: the extractor stores
 * a read, and for a home only a read that is well formed.
 */
export function* readCalls(db, schema, since = {}, isStored = (call) => call.read !== null) {
  const have = readPartTables(db);
  const hasStoredCopy = (call) => [...v1Calls(db, 0, call)].some(isStored);
  for (const part of partsOf(schema)) {
    if (!have[part] || (part === "v1" && !schema.v1)) continue;
    const calls = part === "v1" ? v1Calls(db, since.v1 || 0) : v2Calls(db, since.v2 || 0);
    for (const call of calls) {
      if (part === "v2" && have.v1 && schema.v1 && hasStoredCopy(call)) continue;
      yield call;
    }
  }
}

// The 1.x calls updated since `since`, or with `ofCall` the 1.x parts of that call whatever their time.
function* v1Calls(db, since, ofCall = null) {
  const rows = ofCall
    ? db.prepare(readPartQuery("v1", { ofCall: true })).all(since, ofCall.row.session_id, ofCall.callId)
    : db.prepare(readPartQuery("v1")).all(since);
  for (const row of rows) {
    const data = parseJson(row.data);
    const callId = data?.callID;
    if (typeof callId === "string" && callId) yield callOf("v1", row, data, callId);
  }
}

function* v2Calls(db, since) {
  for (const row of db.prepare(readPartQuery("v2")).all(since)) {
    const data = parseJson(row.data);
    if (data && row.call_id) yield callOf("v2", row, data, row.call_id);
  }
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function callOf(part, row, data, callId) {
  const classified = classifyReadPart(part, data, callId);
  return { part, row, outcome: classified.outcome, read: classified.read ?? null, callId };
}

// A completed read as the extractor yields it. The raw working directory is
// kept in `project` and `start` for the caller to resolve.
function toReadItem({ row, read }, roles) {
  return {
    kind: "read",
    harness: HARNESS,
    session_id: row.session_id,
    call_id: read.call_id,
    run: row.session_id,
    role: roles.get(row.session_id) ?? null,
    ts: read.ts,
    project: row.session_dir,
    start: row.session_dir,
    path: read.path,
    whole: read.whole,
    chars: read.chars,
    sessionDirectory: row.session_dir,
  };
}

function finishRead(item, { project, detectRoot }) {
  return { ...item, project, path: relativePath(rootOf(item.start, detectRoot), item.path, item.sessionDirectory) };
}

const partsOf = (schema) => ["v1", "v2"].filter((p) => schema[p]);

export async function* extractOpenCode({ store, config, full = false }) {
  // plans/018: the device's own database, then one per extra home.
  for (const input of inputsFor(HARNESS, config)) {
    yield* extractDatabase({ store, config, full, input });
  }
}

async function* extractDatabase({ store, config, full, input }) {
  if (input.home) {
    yield* extractHomeDatabase({ store, full, input, detectRoot: config.project?.detectRoot !== false });
    return;
  }

  let db;
  try {
    db = new DatabaseSync(input.path, { readOnly: true });
  } catch (err) {
    if (err.code === "ERR_SQLITE_ERROR" || err.code === "ENOENT") return;
    throw err;
  }

  try {
    // Neither part: nothing to read here, and doctor's "opencode db" says why.
    const schema = schemaOf(db);

    // plans/008: same repository-root rule as Claude Code, applied here where
    // `config` is available. See extractClaudeCode for why not inside toEvent.
    const detectRoot = config.project?.detectRoot !== false;
    const branchless = isBranchless(schema);
    const roles = rolesOf(db, schema);
    const home = homeOf(input);
    for (const part of partsOf(schema)) {
      const since = full ? 0 : Number(store.getKV(WATERMARK_KEY[part]) || 0);
      let maxWatermark = since;
      for (const row of db.prepare(messageQuery(part, schema)).all(since)) {
        maxWatermark = Math.max(maxWatermark, row.time_updated);
        const ev = toEvent(row, part, roles);
        if (ev) {
          if (branchless) keepStoredBranch(store, ev);
          if (detectRoot) ev.project = projectRootOf(ev.project);
          ev.home = home;
          yield ev;
        }
      }
      if (maxWatermark > since) store.setKV(WATERMARK_KEY[part], maxWatermark);
    }

    // Recomputed on every sync, with no watermark: a title's usage does not move the session's time_updated.
    for (const ev of remainderEvents(db, schema, roles)) {
      if (!toRecord(ev, store.storedEvent(eventKey(ev)))) continue;
      if (detectRoot) ev.project = projectRootOf(ev.project);
      ev.home = home;
      yield ev;
    }

    const sinceRead = {};
    for (const part of partsOf(schema)) sinceRead[part] = full ? 0 : Number(store.getKV(READ_WATERMARK_KEY[part]) || 0);
    const maxRead = { ...sinceRead };
    for (const call of readCalls(db, schema, sinceRead)) {
      maxRead[call.part] = Math.max(maxRead[call.part], call.row.time_updated);
      if (!call.read) continue;
      const item = toReadItem(call, roles);
      yield finishRead(item, { project: detectRoot ? projectRootOf(item.project) : item.project, detectRoot });
    }
    for (const part of partsOf(schema)) {
      if (maxRead[part] > sinceRead[part]) store.setKV(READ_WATERMARK_KEY[part], maxRead[part]);
    }
  } finally {
    db.close();
  }
}

// The database of an extra home (plans/018). Its events are filed under the
// home's project. The watermarks are per database and part. Whatever goes wrong
// while reading it — not a database, not OpenCode's schema, a value SQLite or
// JavaScript cannot hand over — the database is skipped for this run and the
// other inputs are still read. doctor's "extra homes" check reads it the same
// way (readHomeDatabase) and reports the failure.
async function* extractHomeDatabase({ store, full, input, detectRoot }) {
  // Opened only when it, and any -wal/-shm beside it, really are files inside
  // the home.
  if (!databaseInHome(input.home, input.path)) return;

  const key = (part) => `${WATERMARK_KEY[part]}:${input.path}`;
  const since = {};
  for (const part of ["v1", "v2"]) since[part] = full ? 0 : Number(store.getKV(key(part)) || 0);
  const readKey = (part) => `${READ_WATERMARK_KEY[part]}:${input.path}`;
  const sinceRead = {};
  for (const part of ["v1", "v2"]) sinceRead[part] = full ? 0 : Number(store.getKV(readKey(part)) || 0);
  let read;
  try {
    read = readHomeDatabase(input.path, since, sinceRead, { detectRoot });
  } catch {
    return;
  }
  const home = homeOf(input);
  for (const ev of read.events) {
    ev.project = input.project;
    ev.home = home;
    if (read.branchless) keepStoredBranch(store, ev);
    yield ev;
  }
  for (const ev of read.remainders) {
    if (!toRecord(ev, store.storedEvent(eventKey(ev)))) continue;
    yield { ...ev, project: input.project, home };
  }
  for (const item of read.reads) yield { ...item, project: input.project };
  for (const part of ["v1", "v2"]) {
    if (read.watermarks[part] != null && read.watermarks[part] > since[part]) {
      store.setKV(key(part), read.watermarks[part]);
    }
    if (read.readWatermarks[part] != null && read.readWatermarks[part] > sinceRead[part]) {
      store.setKV(readKey(part), read.readWatermarks[part]);
    }
  }
}

/**
 * The well-formed events of a home's database with `time_updated >= since`
 * (per part), and the highest `time_updated` read per part (null for a part
 * the database does not have). Throws when the file cannot be read as an
 * OpenCode database. Shared by the extractor and by `doctor`, so doctor judges
 * a database by exactly what extraction does with it; the caller must have
 * checked `databaseInHome` first.
 *
 * @param {{v1?: number, v2?: number}} since
 * @param {{v1?: number, v2?: number}} sinceRead the same for the read parts, whose `reads` come back
 * filed as the extractor files them, with a `project` of null for the caller to set
 * @param {{detectRoot?: boolean}} options whether a path is made relative to a repository root
 * `branchless`: the database has a 1.x part but no `workspace.branch` any more
 * (OpenCode 2 replaced it), so the extractor keeps stored branches.
 *
 * `remainders`: the well-formed remainder events of its 2.x sessions (bug 0014), read in one state of the database.
 *
 * @returns {{events: object[], remainders: object[], watermarks: {v1: number|null, v2: number|null},
 *   branchless: boolean}}
 */
export function readHomeDatabase(dbPath, since = {}, sinceRead = {}, { detectRoot = true } = {}) {
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const schema = schemaOf(db);
    if (!schema.v1 && !schema.v2) throw new Error(NOT_OPENCODE);
    const events = [];
    const roles = rolesOf(db, schema);
    const watermarks = { v1: null, v2: null };
    for (const part of partsOf(schema)) {
      let max = since[part] || 0;
      for (const row of db.prepare(homeMessageQuery(part, schema)).all(since[part] || 0)) {
        max = Math.max(max, row.time_updated);
        const ev = toEvent(row, part, roles);
        if (ev && wellFormed(ev)) events.push(ev);
      }
      watermarks[part] = max;
    }
    const reads = [];
    const readWatermarks = { v1: null, v2: null };
    for (const part of partsOf(schema)) readWatermarks[part] = sinceRead[part] || 0;
    // The one rule for storing a read: the path as the extractor files it must be well formed. It decides the
    // reads that are yielded and the 1.x copies that keep a 2.x copy out.
    const filed = (call) => finishRead(toReadItem(call, roles), { project: null, detectRoot });
    const isStored = (call) => call.read !== null && wellFormedRead(filed(call));
    for (const call of readCalls(db, schema, sinceRead, isStored)) {
      readWatermarks[call.part] = Math.max(readWatermarks[call.part], call.row.time_updated);
      if (isStored(call)) reads.push(filed(call));
    }
    const remainders = remainderEvents(db, schema, roles, { home: true });
    return { events, reads, remainders, watermarks, readWatermarks, branchless: isBranchless(schema) };
  } finally {
    db.close();
  }
}

/**
 * How many events a sync into an empty store records from a home's database: its messages' events, and the
 * remainders such a sync keeps. Throws as `readHomeDatabase` does, and the caller must have checked `databaseInHome`.
 */
export function countHomeDatabaseEvents(dbPath) {
  const { events, remainders } = readHomeDatabase(dbPath);
  return events.length + remainders.filter((remainder) => toRecord(remainder, null)).length;
}

// Review finding R2. Once OpenCode 2 has replaced `workspace`, the 1.x part can
// no longer report a branch. A branch it no longer reports did not go away:
// re-reading the boundary row, or a backfill, would otherwise null a stored
// branch and re-record the event as changed. A database that still has the
// column reports its own value, NULL included, as before.
function isBranchless(schema) {
  return schema.v1 && !schema.branch;
}

function keepStoredBranch(store, ev) {
  if (ev.git_branch != null) return;
  const stored = store.storedEvent(eventKey(ev));
  if (stored?.git_branch) ev.git_branch = stored.git_branch;
}

// Never throws: a row it cannot make an event of is null, like a row it would
// ignore. One such row must not end the read of the database.
function toEvent(row, part, roles) {
  try {
    return toEventUnguarded(row, part, roles);
  } catch {
    return null;
  }
}

function toEventUnguarded(row, part, roles) {
  let d;
  try {
    d = JSON.parse(row.data);
  } catch {
    return null;
  }
  // Valid JSON need not be a message: `null`, a number, a string.
  if (!d || typeof d !== "object") return null;
  // 2.x has no role in `data`: its query selects assistant rows by `type`.
  if (part === "v1" && d.role !== "assistant") return null;
  if (!d.tokens || typeof d.tokens !== "object") return null;

  const t = d.tokens;
  const cache = t.cache || {};
  const tsMs = d.time?.completed || d.time?.created || row.time_updated;
  const { provider, model } = modelOf(d, part);

  return {
    harness: HARNESS,
    session_id: row.session_id,
    message_id: row.message_id,
    ts: tsMs,
    provider,
    model,
    agent: d.agent || d.mode || null,
    // Raw working directory; projectRootOf resolves it in the extractor.
    // NOT d.path?.root — OpenCode sets that to '/' when there is no repository,
    // which would make the two harnesses disagree on the rule (plans/008).
    project: row.session_dir || d.path?.cwd || null,
    git_branch: row.branch || null,
    is_sidechain: Boolean(row.parent_id),
    run: row.session_id,
    role: roles.get(row.session_id) ?? null,
    input_tokens: t.input ?? 0,
    output_tokens: t.output ?? 0, // already exclusive of reasoning
    reasoning_tokens: t.reasoning ?? 0,
    cache_read_tokens: cache.read ?? 0,
    cache_write_5m_tokens: cache.write ?? 0, // OpenCode has no TTL split
    cache_write_1h_tokens: 0,
  };
}

// 1.x: data.providerID / data.modelID. 2.x: data.model.{providerID, id}; the
// model's `variant` (the effort level) does not change the id pricing looks up.
function modelOf(d, part) {
  if (part === "v1") return { provider: d.providerID || null, model: d.modelID || null };
  const m = d.model && typeof d.model === "object" ? d.model : {};
  return { provider: m.providerID || null, model: m.id || null };
}

/**
 * Distinct (providerID, modelID) pairs across assistant messages of both
 * parts. Read-only, for `doctor`'s "models priced" check — so it reads the
 * OpenCode DB the same way the extractor does rather than keeping its own copy
 * of the loop.
 */
export function listModels(dbPath) {
  const db = new DatabaseSync(expandHome(dbPath), { readOnly: true });
  const combos = new Set();
  try {
    const schema = schemaOf(db);
    const sql = {
      v1: "SELECT data FROM message",
      v2: "SELECT data FROM session_message WHERE type = 'assistant'",
    };
    for (const part of partsOf(schema)) {
      for (const r of db.prepare(sql[part]).all()) {
        let d;
        try {
          d = JSON.parse(r.data);
        } catch {
          continue;
        }
        if (!d || typeof d !== "object" || (part === "v1" && d.role !== "assistant")) continue;
        const { provider, model } = modelOf(d, part);
        if (model) combos.add(`${provider}\t${model}`);
      }
    }
  } finally {
    db.close();
  }
  return [...combos].map((c) => c.split("\t"));
}

// The counters as `doctor` names them (the rollup column without `tokens_`), from a rollup row or from event fields.
const doctorName = (column) => column.replace(/^tokens_/, "");
const ofRollup = (row) => Object.fromEntries(Object.keys(COUNTERS).map((column) => [doctorName(column), row[column]]));
const ofSums = (sums) =>
  Object.fromEntries(Object.entries(COUNTERS).map(([column, field]) => [doctorName(column), sums[field]]));

/**
 * Read-only helper for `doctor`, in one state of the database: per-session sums
 * vs the session rollup columns, per part, from the sums extraction records
 * (`messageSums`). 1.x is checked over `session`. 2.x over every `session_v2`
 * session, summing what extraction reads for it (review finding R3): its 1.x
 * assistant messages, which alone still hold a converted session's compaction
 * tokens, plus its 2.x assistant rows whose id is not in `message`, plus the
 * remainder the source records (bug 0014). A 2.x session reconciles unless its
 * messages hold more than its rollup in some counter, or its row cannot be read
 * (`unreadable`).
 *
 * @returns {{v1: object|null, v2: object|null}} each {total, ok, mismatches};
 *   v2 also {remainders, remainderTokens}. null for a part the database does not have.
 */
export function reconcile(dbPath) {
  const db = new DatabaseSync(expandHome(dbPath), { readOnly: true });
  try {
    const schema = schemaOf(db);
    return inOneState(db, () => {
      const sums = messageSums(db, schema, rolesOf(db, schema));
      return {
        v1: schema.v1 ? reconcileV1(db, sums.v1) : null,
        v2: schema.v2 ? reconcileV2(db, sums) : null,
      };
    });
  } finally {
    db.close();
  }
}

function reconcileV1(db, sums) {
  const sessions = db.prepare("SELECT * FROM session").all();
  const mismatches = [];
  for (const session of sessions) {
    const got = ofSums(sums.get(session.id) ?? emptySums());
    const want = ofRollup(session);
    const reconciles = Object.keys(got).every((name) => got[name] === want[name]);
    if (!reconciles) mismatches.push({ session: session.id, got, want });
  }
  return { total: sessions.length, ok: sessions.length - mismatches.length, mismatches };
}

function reconcileV2(db, sums) {
  const entries = sessionRemainders(db, sums);
  const unreadable = db.prepare(UNREADABLE_SESSIONS_QUERY).all();
  const mismatches = [];
  const remainderTokens = Object.fromEntries(Object.keys(COUNTERS).map((column) => [doctorName(column), 0]));
  let remainders = 0;
  for (const { row, sums: messages, remainder } of entries) {
    if (!remainder) {
      mismatches.push({ session: row.id, got: ofSums(messages), want: ofRollup(row) });
      continue;
    }
    const counted = ofSums(remainder);
    if (Object.values(counted).every((count) => count === 0)) continue;
    remainders++;
    for (const name of Object.keys(counted)) remainderTokens[name] += counted[name];
  }
  for (const { id } of unreadable) mismatches.push({ session: id, unreadable: true });
  const total = entries.length + unreadable.length;
  return { total, ok: total - mismatches.length, mismatches, remainders, remainderTokens };
}

/**
 * Row counts per part and OpenCode 2's conversion phase, for `doctor`'s
 * "opencode db" check. Throws on a database with neither part.
 */
export function describeDatabase(dbPath) {
  const db = new DatabaseSync(expandHome(dbPath), { readOnly: true });
  try {
    const schema = schemaOf(db);
    if (!schema.v1 && !schema.v2) throw new Error(NOT_OPENCODE);
    const count = (table) => db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get().c;
    return {
      v1: schema.v1 ? { messages: count("message"), sessions: count("session") } : null,
      v2: schema.v2 ? { messages: count("session_message"), sessions: count("session_v2") } : null,
      phase: conversionPhase(db, schema),
    };
  } finally {
    db.close();
  }
}

/**
 * The `phase` of kv row `migration.v1-v2` (2.4.2 writes "completed" when the
 * conversion is done), or null: no `kv` table (every 1.19.6 database), no such
 * row, or a value that is not an object with a text phase.
 */
export function conversionPhase(db, schema = schemaOf(db)) {
  if (!schema.kv) return null;
  const row = db.prepare("SELECT value FROM kv WHERE key = 'migration.v1-v2'").get();
  if (!row || typeof row.value !== "string") return null;
  try {
    const phase = JSON.parse(row.value)?.phase;
    return typeof phase === "string" ? phase : null;
  } catch {
    return null;
  }
}
