// Antigravity CLI source: reads ~/.gemini/antigravity-cli, and the same
// directory under each extra home (feature 0003).
//
// conversations/<id>.db is a SQLite database per conversation. A row of
// `gen_metadata` is one generation, its `data` a protobuf message whose schema
// Google does not publish. The field numbers below were read from the message
// descriptors compiled into the `agy` 1.5.23 binary:
//
//   data 1          the model call
//     4             ModelUsageStats: 2 input_tokens, 3 output_tokens,
//                   4 cache_write_tokens, 5 cache_read_tokens,
//                   9 thinking_output_tokens, 10 response_output_tokens,
//                   11 response_id
//     19            the model's name, a Claude one ending in the session's effort
//     20            custom_metadata, a string map as repeated { 1 key, 2 value };
//                   `last_step_index` names the generation's step, and in a
//                   subagent's conversation `parent_cascade_id` names the
//                   conversation that started it and `subagent_type` its type
//                   (both, and the effort, seen with `agy` 1.5.28 and 1.5.30)
//
// A row of `steps` holds in `metadata` 1.1 the step's creation time in seconds.
// conversation_summaries.db gives per conversation its `last_modified_time` and
// `workspace_uris`, a JSON array of file:// URIs.
//
// The key is the conversation id and the `response_id`. A model call without a
// token counter (a rejected request, a generation left unfinished) gives no
// event. input_tokens excludes the cache reads and is taken as it is;
// output_tokens includes the thinking ones, which are taken out. Antigravity
// reports no cache TTL, so writes count as 5-minute ones.
//
// Resume: a changed conversation is read again in full, on a change of its
// `last_modified_time`. The .db file's own time lags its write-ahead log by
// days, so it cannot serve. Every database is opened read-only.

import { realpathSync } from "node:fs";
import { readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  databaseInHome, homeEvents, homeInputPath, homeOf, inputsFor, listInput, wellFormed, wellFormedLabel,
} from "../homes.js";
import { projectRootOf } from "../project.js";
import { fileIdentity, firstPerFile, keepUnlinked } from "./file-identity.js";
import { providerFromModel } from "./model-vendor.js";
import { decodeFields, messageOf, textOf, varintOf } from "./protobuf.js";

const HARNESS = "antigravity";
const DATABASE_SUFFIX = ".db";
const SUMMARIES_FILE = "conversation_summaries.db";

// The token counters of ModelUsageStats and their field numbers.
const COUNTERS = { input: 2, output: 3, cacheWrite: 4, cacheRead: 5, thinking: 9, response: 10 };

// What `read` returns, or null when it meets bytes that are not what it expects.
function decoded(read) {
  try {
    return read();
  } catch {
    return null;
  }
}

// The counters of a model call, an absent one as 0 since protobuf omits a zero,
// and its response_id. Null when it holds no counter.
function usageOf(call) {
  const stats = messageOf(call, 4);
  if (!stats || !Object.values(COUNTERS).some((number) => stats.has(number))) return null;
  const counts = Object.fromEntries(
    Object.entries(COUNTERS).map(([name, number]) => [name, varintOf(stats, number) ?? 0]),
  );
  return { ...counts, responseId: decoded(() => textOf(stats, 11)) || null };
}

// A `custom_metadata` entry as [key, value], or null.
function metadataEntry(bytes) {
  return decoded(() => {
    const entry = decodeFields(bytes);
    return [textOf(entry, 1), textOf(entry, 2)];
  });
}

// The `custom_metadata` of a model call. The last entry of a key wins, as
// protobuf reads a map.
function metadataOf(call) {
  return new Map((call.get(20) ?? []).map(metadataEntry).filter(Boolean));
}

function lastStepIndexOf(metadata) {
  const value = metadata.get("last_step_index");
  const index = /^\d+$/.test(value ?? "") ? Number(value) : null;
  return Number.isSafeInteger(index) ? index : null;
}

// A subagent's generation names the conversation that started it. A type that is
// unfit is dropped here, since the whole event of a home would be dropped for it.
function subagentFieldsOf(metadata) {
  if (!metadata.get("parent_cascade_id")) return { agent: null, role: null, is_sidechain: false };
  const type = metadata.get("subagent_type");
  const label = type && wellFormedLabel(type) ? type : null;
  return { agent: label, role: label, is_sidechain: true };
}

// The price table keys on the model, and the effort changes how many tokens are
// used, not what one costs.
function withoutEffort(name) {
  return name.replace(/-(none|low|medium|high|xhigh|max)$/, "");
}

function generationEvent(usage, model, metadata) {
  return {
    harness: HARNESS,
    message_id: usage.responseId,
    provider: providerFromModel(model),
    model,
    ...subagentFieldsOf(metadata),
    git_branch: null,
    input_tokens: usage.input,
    output_tokens: Math.max(0, usage.output - usage.thinking),
    reasoning_tokens: usage.thinking,
    cache_read_tokens: usage.cacheRead,
    cache_write_5m_tokens: usage.cacheWrite,
    cache_write_1h_tokens: 0,
  };
}

/**
 * One `gen_metadata.data` blob, as `{ modelCall, counters, event, lastStepIndex,
 * problems }`. `event` lacks `session_id`, `run`, `ts` and `project`, which the
 * conversation supplies, and is null without counters or a response_id, and for
 * a model name that does not decode. `problems` names what a row with counters
 * lacks. Never throws.
 */
export function parseGeneration(data) {
  const nothing = { modelCall: false, counters: false, event: null, lastStepIndex: null, problems: [] };
  const call = decoded(() => messageOf(decodeFields(data), 1));
  if (!call) return nothing;
  const usage = decoded(() => usageOf(call));
  if (!usage) return { ...nothing, modelCall: true };

  // Wrapped, to tell a name that does not decode from an absent one, which still
  // gives an event.
  const name = decoded(() => ({ text: textOf(call, 19) }));
  const model = name?.text ? withoutEffort(name.text) : null;
  const problems = [];
  if (!model) problems.push("no model name");
  if (!usage.responseId) problems.push("no response_id");
  const metadata = metadataOf(call);
  return {
    modelCall: true,
    counters: true,
    event: name && usage.responseId ? generationEvent(usage, model, metadata) : null,
    lastStepIndex: lastStepIndexOf(metadata),
    problems,
  };
}

/** The creation time of a step in milliseconds, or null. Never throws. */
export function stepTimeOf(metadata) {
  const seconds = decoded(() => varintOf(messageOf(decodeFields(metadata), 1), 1));
  const milliseconds = seconds * 1000;
  return seconds && !Number.isNaN(new Date(milliseconds).getTime()) ? milliseconds : null;
}

// One entry of a conversations directory with how it was reached, or null for
// one that is not a database file.
async function listedConversation(directory, entry) {
  const conversationId = entry.name.slice(0, -DATABASE_SUFFIX.length);
  if (!entry.name.endsWith(DATABASE_SUFFIX) || !conversationId) return null;
  if (!entry.isFile() && !entry.isSymbolicLink()) return null;
  const path = join(directory, entry.name);
  try {
    if (!(await stat(path)).isFile()) return null;
    const conversation = { conversationId, path, realPath: await realpath(path), fileId: await fileIdentity(path) };
    return { conversation, viaLink: entry.isSymbolicLink() };
  } catch {
    return null; // a link that leads nowhere
  }
}

/**
 * Every conversation database under a root, as `{ conversationId, path,
 * realPath, fileId }`, each once however many paths lead to it, under one
 * reached without a symlink where there is one. A missing directory is empty.
 * Shared with `doctor`.
 */
export async function listConversations(root) {
  const directory = join(root, "conversations");
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
  const byIdentity = new Map();
  for (const entry of entries) {
    const listed = await listedConversation(directory, entry);
    if (listed) keepUnlinked(byIdentity, listed.conversation.fileId, listed);
  }
  return [...byIdentity.values()].map((listed) => listed.conversation);
}

// Runs `read` on a database opened read-only, which takes in its write-ahead log
// and leaves a writer be. Throws unless each of `tables` is an ordinary table: a
// view of one of these names could hide an arbitrarily expensive query.
function readDatabase(path, tables, read) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    const isTable = db.prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%' AND name = ?",
    );
    const missing = tables.filter((table) => !isTable.get(table));
    if (missing.length) throw new Error(`not an Antigravity database: no table ${missing.join(", ")}`);
    return read(db);
  } finally {
    db.close();
  }
}

// The first file:// URI of a `workspace_uris` value as a path, or null.
function projectOf(workspaceUris) {
  return decoded(() => {
    const uri = JSON.parse(workspaceUris).find((entry) => typeof entry === "string" && entry.startsWith("file://"));
    return uri ? fileURLToPath(uri) : null;
  });
}

/**
 * conversation_summaries.db as a map from conversation id to `{ lastModified,
 * project }`, empty when it is missing or cannot be read. `lastModified` is the
 * stored time with its SQLite type: the column's format is not documented, so
 * it is compared as it is.
 */
export function readSummaries(root) {
  // quote() gives any value as text, an integer too large for JavaScript included.
  const query = `SELECT conversation_id,
      typeof(last_modified_time) AS type,
      quote(last_modified_time) AS time,
      CASE WHEN typeof(workspace_uris) = 'text' THEN workspace_uris END AS uris
    FROM conversation_summaries WHERE typeof(conversation_id) = 'text'`;
  const rows = decoded(() =>
    readDatabase(join(root, SUMMARIES_FILE), ["conversation_summaries"], (db) => db.prepare(query).all()),
  );
  return new Map(
    (rows ?? []).map((row) => [
      row.conversation_id,
      { lastModified: JSON.stringify([row.type, row.time]), project: projectOf(row.uris) },
    ]),
  );
}

// The rows of a conversation. SQLite does not enforce column types, and a home's
// database may hold anything, so a row without the expected ones is left out.
function conversationRows(db) {
  const generations = db
    .prepare("SELECT data FROM gen_metadata WHERE typeof(idx) = 'integer' AND typeof(data) = 'blob' ORDER BY idx")
    .all();
  const steps = db
    .prepare(
      `SELECT idx, metadata FROM steps
       WHERE typeof(idx) = 'integer' AND idx BETWEEN 0 AND ${Number.MAX_SAFE_INTEGER} AND typeof(metadata) = 'blob'
       ORDER BY idx`,
    )
    .all();
  return { generations, steps };
}

// The time of a generation: that of the step it names, else of the first step,
// else null. Neither changes as the conversation goes on.
function timeLookup(steps) {
  const times = new Map(steps.map(({ idx, metadata }) => [idx, stepTimeOf(metadata)]));
  const first = steps.length ? times.get(steps[0].idx) : null;
  return (lastStepIndex) => times.get(lastStepIndex) ?? first;
}

/**
 * One conversation database read in full: its `events`, the number of rows with
 * a model call (`modelCalls`) and of those without token counters
 * (`withoutCounters`), and in `problems` what rows with counters lack. Throws
 * when the database cannot be read. The extractor and `doctor` both use it, so
 * they judge a conversation alike.
 */
export function readConversation(dbPath, { conversationId, project = null }) {
  const { generations, steps } = readDatabase(dbPath, ["gen_metadata", "steps"], conversationRows);
  const timeOf = timeLookup(steps);
  const result = { events: [], modelCalls: 0, withoutCounters: 0, problems: [] };
  for (const { data } of generations) {
    const { modelCall, counters, event, lastStepIndex, problems } = parseGeneration(data);
    if (!modelCall) continue;
    result.modelCalls++;
    if (!counters) {
      result.withoutCounters++;
      continue;
    }
    const time = timeOf(lastStepIndex);
    result.problems.push(...problems, ...(time === null ? ["no step time"] : []));
    if (!event || time === null) continue;
    result.events.push({ ...event, session_id: conversationId, run: conversationId,
      ts: new Date(time).toISOString(), project });
  }
  return result;
}

// Whether a home's database may be opened. SQLite follows a link and opens the
// -wal and -shm beside its target, so the real path is what is checked.
function openableInHome(home, path) {
  const real = decoded(() => realpathSync(path));
  return real !== null && databaseInHome(home, real);
}

function summariesOf({ path, home }) {
  if (home && !openableInHome(home, join(path, SUMMARIES_FILE))) return new Map();
  return readSummaries(path);
}

/** The conversations the extractor reads of one input of `inputsFor`. */
export async function conversationsOf(input) {
  const conversations = await listInput(input, listConversations, (conversation) => conversation.path);
  if (!input.home) return conversations;
  return conversations.filter(({ realPath }) => openableInHome(input.home, realPath));
}

// Every conversation to read, with the input it belongs to and its summary. A
// database has one watermark across inputs too: the first input to reach it
// keeps it. The summaries are read before any conversation, so that a change
// written during the run moves the time past the stored one.
async function conversationsToRead(config) {
  const found = [];
  for (const input of inputsFor(HARNESS, config)) {
    const summaries = summariesOf(input);
    for (const conversation of await conversationsOf(input)) {
      found.push({ ...conversation, input, summary: summaries.get(conversation.conversationId) });
    }
  }
  return found.filter(firstPerFile());
}

// Under `watermark:`, so that a backfill deletes it along with the others. By the
// file's device and inode, which hard links share and their paths do not.
const watermarkKey = (fileId) => `watermark:${HARNESS}:${fileId}`;

export async function* extractAntigravity({ store, config, full = false }) {
  const detectRoot = config.project?.detectRoot !== false;
  for (const { conversationId, realPath, fileId, input, summary } of await conversationsToRead(config)) {
    const key = watermarkKey(fileId);
    if (!full && summary && store.getKV(key) === summary.lastModified) continue;
    // One damaged database must not end the sync, in the device's own input as
    // in a home. Its watermark is not stored, and `doctor` names it.
    const read = decoded(() => readConversation(realPath, { conversationId, project: summary?.project }));
    if (!read) continue;
    if (input.home) {
      yield* homeEvents(read.events, input);
    } else {
      const home = homeOf(input);
      for (const event of read.events) {
        if (detectRoot) event.project = projectRootOf(event.project);
        event.home = home;
        yield event;
      }
    }
    if (summary) store.setKV(key, summary.lastModified);
  }
}

/** How many events a home's conversation gives. Throws when the database cannot be read. */
export function countConversationEvents({ conversationId, realPath }) {
  return readConversation(realPath, { conversationId }).events.filter(wellFormed).length;
}

/**
 * How many events a home's conversations give, read in full the way the
 * extractor reads them, and those it would skip, each as `{ path, error }`:
 * `error` is null for a database that is not a file inside its home. For
 * `doctor`.
 */
export async function summarizeHome(home) {
  const root = homeInputPath(HARNESS, home);
  const summary = { events: 0, skipped: [] };
  let conversations = [];
  try {
    conversations = await listConversations(root);
  } catch (error) {
    summary.skipped.push({ path: root, error });
  }
  for (const { conversationId, path, realPath } of conversations) {
    if (!openableInHome(home, realPath)) {
      summary.skipped.push({ path, error: null });
      continue;
    }
    try {
      summary.events += countConversationEvents({ conversationId, realPath });
    } catch (error) {
      summary.skipped.push({ path, error });
    }
  }
  return summary;
}
