// Codex source: reads ~/.codex/sessions/<YYYY>/<MM>/<DD>/rollout-*.jsonl, and the
// same tree under each extra home (feature 0002).
//
// A rollout file is append-only, one session or one subagent of a session. A
// `token_usage_record` line is one API response, and its `session_id` and
// `response_id` are the key. The `token_count` lines carry the same counts, but
// repeat and have no id, so they are ignored.
//
// A record takes its other fields from lines before it: provider, cwd, branch
// and source from the file's FIRST `session_meta` (a subagent's file also holds
// a copy of its parent's), the model from the last `turn_context`, and the
// service tier from the last `thread_settings_applied`. These make up the
// file's context. A run that resumes inside a file has not read those lines, so
// the context is stored beside the file's cursor.
//
// The priority tier is OpenAI's fast tier, recorded as `<model>-fast` as
// OpenCode names it. input_tokens includes the cached and cache-written ones and
// output_tokens the reasoning ones, so both are taken out. Codex reports no
// cache TTL, so writes count as 5-minute ones.

import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { homeEvents, inputsFor, listInput, wellFormed } from "../homes.js";
import { projectRootOf } from "../project.js";
import { NO_CURSORS, readAppendedLines } from "./appended-lines.js";
import { fileIdentity, firstPerFile, keepUnlinked } from "./file-identity.js";

const HARNESS = "codex";
const DATE_LEVELS = 3; // <YYYY>/<MM>/<DD>

const COUNTERS = [
  "input_tokens",
  "cached_input_tokens",
  "cache_write_input_tokens",
  "output_tokens",
  "reasoning_output_tokens",
  "total_tokens",
];

/**
 * Every rollout file under a sessions root, as `{ path, fileId }` in readdir
 * order, each once however many paths lead to it, under one reached without a
 * symlink where there is one. A missing root is empty, and a directory below it
 * that cannot be read is skipped. Shared with `doctor`.
 */
export async function listRollouts(root) {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }

  let directories = [{ path: root, entries, viaLink: false }];
  for (let level = 0; level < DATE_LEVELS; level++) directories = await subdirectoriesOf(directories);

  const byIdentity = new Map();
  for (const directory of directories) {
    for (const entry of directory.entries) {
      const listed = await listedRollout(directory, entry);
      if (listed) keepUnlinked(byIdentity, listed.rollout.fileId, listed);
    }
  }
  return [...byIdentity.values()].map((listed) => listed.rollout);
}

async function subdirectoriesOf(directories) {
  const found = [];
  for (const parent of directories) {
    for (const entry of parent.entries) {
      const directory = await listedDirectory(parent, entry);
      if (directory) found.push(directory);
    }
  }
  return found;
}

async function listedDirectory(parent, entry) {
  if (!entry.isDirectory() && !entry.isSymbolicLink()) return null;
  const path = join(parent.path, entry.name);
  try {
    const entries = await readdir(path, { withFileTypes: true });
    return { path, entries, viaLink: parent.viaLink || entry.isSymbolicLink() };
  } catch {
    return null;
  }
}

async function listedRollout(directory, entry) {
  if (!/^rollout-.*\.jsonl$/.test(entry.name)) return null;
  if (!entry.isFile() && !entry.isSymbolicLink()) return null;
  const path = join(directory.path, entry.name);
  try {
    const rollout = { path, fileId: await fileIdentity(path) };
    return { rollout, viaLink: directory.viaLink || entry.isSymbolicLink() };
  } catch {
    return null; // a link that leads nowhere
  }
}

function textOrNull(value) {
  return typeof value === "string" ? value : null;
}

// What a file's first `session_meta` says of it. A subagent's `source` is an
// object that holds its role.
function sessionFields(payload) {
  const source = payload?.source;
  return {
    provider: textOrNull(payload?.model_provider),
    cwd: textOrNull(payload?.cwd),
    gitBranch: textOrNull(payload?.git?.branch),
    agent: textOrNull(source) ?? textOrNull(source?.subagent?.thread_spawn?.agent_role),
  };
}

/**
 * The context of a file after one more of its parsed lines, `{ provider, cwd,
 * gitBranch, agent, model, serviceTier }`, with only what the lines so far said.
 */
function nextContext(context, record) {
  const payload = record?.payload;
  switch (record?.type) {
    case "session_meta":
      // `provider` is set, if only to null, once a session_meta has been seen.
      return "provider" in context ? context : { ...context, ...sessionFields(payload) };
    case "turn_context":
      return { ...context, model: textOrNull(payload?.model) };
    case "event_msg":
      if (payload?.type !== "thread_settings_applied") return context;
      return { ...context, serviceTier: textOrNull(payload.thread_settings?.service_tier) };
    default:
      return context;
  }
}

/**
 * One line of a rollout file, as `{ record, event }`: `record` is the parsed
 * line or null, and `event` is that of a `token_usage_record` that has the shape
 * to be keyed and counted, or null. `project` is the raw cwd. Never throws.
 */
export function parseRolloutLine(line, context) {
  let record = null;
  try {
    record = JSON.parse(line);
  } catch {
    // Not JSON.
  }
  const event = record?.type === "token_usage_record" ? usageEvent(record, context) : null;
  return { record, event };
}

function isId(value) {
  return typeof value === "string" && value !== "";
}

// The six counters of a `usage`, a missing one as 0, or null when it is not an
// object or one of them is not a count.
function countsOf(usage) {
  if (!usage || typeof usage !== "object") return null;
  const counts = Object.fromEntries(COUNTERS.map((name) => [name, name in usage ? usage[name] : 0]));
  const valid = Object.values(counts).every((count) => Number.isSafeInteger(count) && count >= 0);
  return valid ? counts : null;
}

function usageEvent({ timestamp, payload }, context) {
  const counts = countsOf(payload?.usage);
  if (!counts || !isId(payload.session_id) || !isId(payload.response_id)) return null;
  if (typeof timestamp !== "string" || Number.isNaN(Date.parse(timestamp))) return null;

  const { cached_input_tokens: cached, cache_write_input_tokens: written, reasoning_output_tokens: reasoning } = counts;
  const model = context.model ?? null;
  return {
    harness: HARNESS,
    session_id: payload.session_id,
    message_id: payload.response_id,
    ts: timestamp,
    provider: context.provider ?? null,
    model: model && context.serviceTier === "priority" ? `${model}-fast` : model,
    agent: context.agent ?? null,
    project: context.cwd ?? null,
    git_branch: context.gitBranch ?? null,
    is_sidechain: isId(payload.thread_id) && payload.thread_id !== payload.session_id,
    input_tokens: Math.max(0, counts.input_tokens - cached - written),
    output_tokens: Math.max(0, counts.output_tokens - reasoning),
    reasoning_tokens: reasoning,
    cache_read_tokens: cached,
    cache_write_5m_tokens: written,
    cache_write_1h_tokens: 0,
  };
}

// Reads a file in full and stores nothing, for `doctor`.
const NO_STORE = { ...NO_CURSORS, getKV: () => null, setKV: () => {} };

// Under `watermark:`, so that a backfill deletes it along with the cursors.
const contextKey = (path) => `watermark:${HARNESS}:${path}`;

// The stored context of a file, when it is the one of the file's cursor, else
// null.
function resumedContext(store, path) {
  const cursor = store.getFileCursor(path);
  if (!cursor) return null;
  try {
    const stored = JSON.parse(store.getKV(contextKey(path)));
    return stored.inode === cursor.inode && stored.offset === cursor.offset ? stored.context : null;
  } catch {
    return null;
  }
}

// The complete lines added to a rollout file, each parsed with the context of
// the lines before it. Without the context of the lines already read, the file
// is read again from its start: the key is the response's own id, so nothing is
// counted twice.
async function* rolloutLines({ store, path, full }) {
  const resumed = full ? null : resumedContext(store, path);
  let context = resumed ?? {};
  let readAny = false;
  for await (const { line, offset, complete } of readAppendedLines({ store, path, full: !resumed })) {
    readAny = true;
    if (offset === 0) context = {}; // a new file under the old path starts afresh
    if (!complete) continue;
    const parsed = parseRolloutLine(line, context);
    context = nextContext(context, parsed.record);
    yield parsed;
  }
  // Only a read that ran to its end stored a cursor for the context to go with.
  const cursor = readAny && store.getFileCursor(path);
  if (cursor) store.setKV(contextKey(path), JSON.stringify({ inode: cursor.inode, offset: cursor.offset, context }));
}

async function* newEvents(options) {
  for await (const { event } of rolloutLines(options)) {
    if (event) yield event;
  }
}

// Every rollout to read, with the input it belongs to. A file has one resume
// point across inputs too: the first input to reach it keeps it.
async function rolloutsToRead(config) {
  const found = [];
  for (const input of inputsFor(HARNESS, config)) {
    const rollouts = await listInput(input, listRollouts, (rollout) => rollout.path);
    found.push(...rollouts.map((rollout) => ({ rollout, input })));
  }
  const isFirst = firstPerFile();
  return found.filter(({ rollout }) => isFirst(rollout));
}

export async function* extractCodex({ store, config, full = false }) {
  const detectRoot = config.project?.detectRoot !== false;
  for (const { rollout, input } of await rolloutsToRead(config)) {
    const events = newEvents({ store, full, path: rollout.path });
    if (input.home) {
      yield* homeEvents(events, input.project);
      continue;
    }
    for await (const event of events) {
      if (detectRoot) event.project = projectRootOf(event.project);
      yield event;
    }
  }
}

// The provider and model pairs of events, keyed so that each is kept once.
function addPair(pairs, { provider, model }) {
  pairs.set(JSON.stringify([provider, model]), [provider, model]);
}

/**
 * How many events a home's rollout gives, and their provider and model pairs,
 * read in full the way the extractor reads it. Rejects when the file cannot be
 * read. For `doctor`.
 */
export async function summarizeHomeRollout(path) {
  const summary = { events: 0, pairs: new Map() };
  for await (const event of newEvents({ store: NO_STORE, full: true, path })) {
    if (!wellFormed(event)) continue;
    summary.events++;
    addPair(summary.pairs, event);
  }
  return summary;
}

// The token_usage_record lines of a file, each with its event, and whether it
// has token_count lines.
async function readUsage(path) {
  const usage = { records: [], hasTokenCount: false };
  for await (const { record, event } of rolloutLines({ store: NO_STORE, path, full: true })) {
    if (record?.type === "token_usage_record") usage.records.push({ payload: record.payload, event });
    if (record?.type === "event_msg" && record.payload?.type === "token_count") usage.hasTokenCount = true;
  }
  return usage;
}

// How a file's records fail to add up to the thread totals Codex wrote with the
// last of them, or null.
function differenceOf({ records, hasTokenCount }) {
  if (!records.length) return hasTokenCount ? "token_count lines and no token_usage_record" : null;
  const total = records.at(-1).payload?.thread_token_usage;
  if (!total) return "the last record has no thread_token_usage";
  for (const counter of COUNTERS) {
    const sum = records.reduce((before, { payload }) => before + (Number(payload?.usage?.[counter]) || 0), 0);
    const written = total[counter] ?? 0;
    if (sum !== written) return `${counter}: records ${sum}, thread_token_usage ${written}`;
  }
  return null;
}

/**
 * Every rollout under a root read in full, as the extractor reads it, and each
 * file's records held against its own thread totals. For `doctor`.
 *
 * `records` counts token_usage_record lines, of which `withoutResponseId` and
 * `withoutShape` give no event. `pairs` are the provider and model pairs of the
 * events, and each of `mismatches` names its file.
 */
export async function reconcileRollouts(root) {
  const rollouts = await listRollouts(root);
  const result = {
    files: rollouts.length,
    records: 0,
    withoutResponseId: 0,
    withoutShape: 0,
    pairs: new Map(),
    mismatches: [],
  };
  for (const { path } of rollouts) {
    const usage = await readUsage(path);
    for (const { payload, event } of usage.records) {
      result.records++;
      if (event) addPair(result.pairs, event);
      else if (isId(payload?.response_id)) result.withoutShape++;
      else result.withoutResponseId++;
    }
    const difference = differenceOf(usage);
    if (difference) result.mismatches.push(`${path}: ${difference}`);
  }
  return result;
}
