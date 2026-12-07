// Junie CLI source — reads ~/.junie/sessions/<session>/events.jsonl, and the
// same tree under each extra home (feature 0001).
//
// events.jsonl is append-only. A `SessionA2uxEvent` line whose agentEvent is an
// `LlmResponseMetadataEvent` is one LLM response, with one event per entry of
// its `modelUsage`. A response has no id, so the key is the byte offset of its
// line and the entry's index. summary.json holds per-agent totals, which serve
// as doctor's check rather than as the source.
//
// The time of an event is the start of its task, from the task id, which holds
// local time (junieTs). createdAt and projectDir of a session come from its
// summary.json, else from <root>/index.jsonl.
//
// inputTokens excludes cache reads and cache writes. Junie reports no reasoning
// count and no cache TTL, so writes count as 5-minute ones. Its own `cost` is
// not stored. It routes every model through its own provider, so the provider
// is the model's vendor, read from the name.

import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileInHome, inputsFor, wellFormed } from "../homes.js";
import { projectRootOf } from "../project.js";
import { readAppendedLines } from "./appended-lines.js";

const HARNESS = "junie";

const PROVIDERS = [
  [/^claude-/, "anthropic"],
  [/^(gpt-|o\d+(-|$))/, "openai"],
  [/^gemini-/, "google"],
];

/** The vendor of a model by its name, or null, which leaves it unpriced. */
export function providerFromModel(model) {
  if (typeof model !== "string") return null;
  return PROVIDERS.find(([pattern]) => pattern.test(model))?.[1] ?? null;
}

const QUARTER_HOUR = 15 * 60_000;
const EARLIEST_BEFORE_CREATION = 60_000;

/**
 * The start of a task in UTC, as an ISO string. Both ids hold local wall-clock
 * time, and the session's differs from `createdAt` by the offset of the device
 * that ran it, so nothing depends on the zone of the reading device. `createdAt`
 * is the answer when an id does not parse or the task would start more than a
 * minute before the session. Only `createdAt` bounds the result, because it does
 * not change between reads.
 */
export function junieTs({ taskId, sessionId, createdAt }) {
  const task = wallClock("task", taskId);
  const session = wallClock("session", sessionId);
  const created = new Date(createdAt).toISOString();
  if (task === null || session === null) return created;
  const offset = Math.round((session - createdAt) / QUARTER_HOUR) * QUARTER_HOUR;
  const start = task - offset;
  return start < createdAt - EARLIEST_BEFORE_CREATION ? created : new Date(start).toISOString();
}

// The `<kind>-YYMMDD-HHMMSS` of an id as milliseconds, as if it were UTC, or
// null when the id has no such, real, date and time.
function wallClock(kind, id) {
  const match = new RegExp(`^${kind}-(\\d{2})(\\d{2})(\\d{2})-(\\d{2})(\\d{2})(\\d{2})(-|$)`).exec(id);
  if (!match) return null;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
  const time = Date.UTC(2000 + year, month - 1, day, hour, minute, second);
  // Date.UTC rolls an impossible date over into the next one.
  const written = `20${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}`;
  return new Date(time).toISOString().startsWith(written) ? time : null;
}

/**
 * The events of one line of events.jsonl, one per `modelUsage` entry, or null
 * for a line that is not a response. `project` is the raw projectDir. Shared
 * with `doctor`.
 *
 * Never throws, for the reason parseRecord of the Claude Code source does not.
 */
export function parseResponseLine(line, session) {
  try {
    return responseEvents(JSON.parse(line), session);
  } catch {
    return null;
  }
}

function responseEvents(record, { sessionId, offset, createdAt, projectDir }) {
  const response = record?.event?.agentEvent;
  if (record?.kind !== "SessionA2uxEvent" || response?.kind !== "LlmResponseMetadataEvent") return null;
  if (!Array.isArray(response.modelUsage)) return null;

  const ts = junieTs({ taskId: record.taskId, sessionId, createdAt });
  return response.modelUsage.flatMap((usage, index) => {
    if (!usage || typeof usage !== "object") return [];
    return {
      harness: HARNESS,
      session_id: sessionId,
      message_id: `${offset}:${index}`,
      ts,
      provider: providerFromModel(usage.model),
      model: usage.model ?? null,
      agent: response.agent?.name ?? null,
      project: projectDir,
      git_branch: null,
      is_sidechain: response.agent?.kind !== "MainAgent",
      input_tokens: usage.inputTokens ?? 0,
      output_tokens: usage.outputTokens ?? 0,
      reasoning_tokens: 0,
      cache_read_tokens: usage.cacheInputTokens ?? 0,
      cache_write_5m_tokens: usage.cacheCreateTokens ?? 0,
      cache_write_1h_tokens: 0,
    };
  });
}

/**
 * Every session under a sessions root that has an events.jsonl, as
 * `{ sessionId, dir, eventsPath }` in readdir order, each file once however many
 * paths lead to it. Of those paths, one reached without a symlink is kept, so
 * that a file keeps the path its cursor is stored under. A missing root is
 * empty, not an error. Shared with `doctor`.
 */
export async function listSessions(root) {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }

  const byRealPath = new Map(); // a Map keeps the first listing's position on replace
  for (const entry of entries) {
    if (!entry.name.startsWith("session-")) continue;
    const dir = join(root, entry.name);
    const eventsPath = join(dir, "events.jsonl");
    let viaLink;
    let real;
    try {
      await stat(eventsPath);
      viaLink = entry.isSymbolicLink() || (await lstat(eventsPath)).isSymbolicLink();
      real = await realpath(eventsPath);
    } catch {
      continue; // no events.jsonl, or a directory that cannot be entered
    }
    const kept = byRealPath.get(real);
    if (!kept || (kept.viaLink && !viaLink)) {
      byRealPath.set(real, { sessionId: entry.name, dir, eventsPath, viaLink });
    }
  }
  return [...byRealPath.values()].map(({ viaLink, ...session }) => session);
}

/**
 * The text of a file beside the sessions, or null when it cannot be read or, in
 * a home, is not a file of that home.
 */
async function readBeside(path, home) {
  if (home && !fileInHome(home, path)) return null;
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

function parseObject(text) {
  try {
    const value = JSON.parse(text);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

/** <root>/index.jsonl as a map from session id to its entry. */
export async function readIndex(root, home) {
  const text = (await readBeside(join(root, "index.jsonl"), home)) ?? "";
  const entries = text.split("\n").map(parseObject).filter(Boolean);
  return new Map(entries.map((entry) => [entry.sessionId, entry]));
}

/** A session's summary.json, or null. */
export async function readSummary(session, home) {
  return parseObject(await readBeside(join(session.dir, "summary.json"), home));
}

/**
 * `{ createdAt, projectDir }` of a session, each from its summary.json, else
 * from its index entry, and null when neither has it.
 */
export async function sessionMeta(session, index, home) {
  const sources = [await readSummary(session, home), index.get(session.sessionId)];
  const first = (key, isValid) => sources.map((source) => source?.[key]).find(isValid) ?? null;
  return {
    createdAt: first("createdAt", Number.isFinite),
    projectDir: first("projectDir", (value) => typeof value === "string"),
  };
}

export async function* extractJunie({ store, config, full = false }) {
  const detectRoot = config.project?.detectRoot !== false;
  for (const input of inputsFor(HARNESS, config)) {
    const index = await readIndex(input.path, input.home);
    for (const session of await sessionsOf(input)) {
      const meta = await sessionMeta(session, index, input.home);
      // No event has a time without createdAt. The file is left unread, so that
      // its cursor does not pass responses of a session not yet named anywhere.
      if (meta.createdAt === null) continue;
      const events = newEvents({ store, full, session, meta });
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
}

// The sessions to read for one input. In a home only files that really are in it
// are read, and a root that cannot be listed is skipped.
async function sessionsOf(input) {
  if (!input.home) return listSessions(input.path);
  let sessions;
  try {
    sessions = await listSessions(input.path);
  } catch {
    return [];
  }
  return sessions.filter((session) => fileInHome(input.home, session.eventsPath));
}

// The events of the complete lines added to a session's events.jsonl.
async function* newEvents({ store, full, session, meta }) {
  for await (const { line, offset, complete } of readAppendedLines({ store, path: session.eventsPath, full })) {
    if (!complete) continue;
    yield* parseResponseLine(line, { sessionId: session.sessionId, offset, ...meta }) ?? [];
  }
}

// A home's content is untrusted: an event that is not well formed is dropped,
// and a file that cannot be read is given up on without ending the sync, its
// cursor not stored. doctor's "extra homes" check reports such a file.
async function* homeEvents(events, project) {
  try {
    for await (const event of events) {
      if (!wellFormed(event)) continue;
      event.project = project;
      yield event;
    }
  } catch {
    // Skipped.
  }
}

// Reading in full without touching any stored cursor, for doctor.
const NO_CURSORS = { getFileCursor: () => null, setFileCursor: () => {} };

/**
 * How many events a home's session gives, read in full the way the extractor
 * reads it. Rejects when events.jsonl cannot be read. For `doctor`.
 */
export async function countHomeEvents(session, meta) {
  let count = 0;
  for await (const event of newEvents({ store: NO_CURSORS, full: true, session, meta })) {
    if (meta.createdAt !== null && wellFormed(event)) count++;
  }
  return count;
}

// The summary's counters, and the event field each one is.
const COUNTERS = {
  inputTokens: "input_tokens",
  cacheInputTokens: "cache_read_tokens",
  cacheCreateTokens: "cache_write_5m_tokens",
  outputTokens: "output_tokens",
};

/**
 * Every session under a root read in full, as the extractor reads it, and held
 * against the totals of its summary.json, per agent and model. For `doctor`.
 *
 * `responses` counts response lines, `models` is the set of model names, and
 * each of `mismatches` names its session. A session with usage but no creation
 * time gives no events, so it is counted and not compared.
 */
export async function reconcileSessions(root) {
  const sessions = await listSessions(root);
  const index = await readIndex(root, null);
  const result = {
    sessions: sessions.length,
    responses: 0,
    withoutSummary: 0,
    withoutCreatedAt: 0,
    mismatches: [],
    models: new Set(),
  };
  for (const session of sessions) {
    const meta = await sessionMeta(session, index, null);
    const responses = await readResponses(session, meta);
    const events = responses.flat();
    for (const { model } of events) if (model) result.models.add(model);
    if (events.length && meta.createdAt === null) {
      result.withoutCreatedAt++;
      continue;
    }
    result.responses += responses.length;
    const summary = await readSummary(session, null);
    if (!summary) {
      if (events.length) result.withoutSummary++;
      continue;
    }
    const difference = firstDifference(totalsOfEvents(events), totalsOfSummary(summary));
    if (difference) result.mismatches.push(`${session.sessionId}: ${difference}`);
  }
  return result;
}

// The events of each response line of a session. Without a creation time the
// events have no meaningful `ts`, which no caller of this reads.
async function readResponses(session, meta) {
  const out = [];
  const lines = readAppendedLines({ store: NO_CURSORS, path: session.eventsPath, full: true });
  for await (const { line, offset, complete } of lines) {
    if (!complete) continue;
    const context = { sessionId: session.sessionId, offset, ...meta, createdAt: meta.createdAt ?? 0 };
    const events = parseResponseLine(line, context);
    if (events?.length) out.push(events);
  }
  return out;
}

// Totals as a map from `<agent> <model> <counter>` to a sum. The main agent is
// "main" whatever it is called, as the summary keeps it apart from subagents.
function addTotals(totals, agent, model, counts) {
  for (const counter of Object.keys(COUNTERS)) {
    const key = `${agent} ${model} ${counter}`;
    totals.set(key, (totals.get(key) ?? 0) + (Number(counts[counter]) || 0));
  }
}

function totalsOfEvents(events) {
  const totals = new Map();
  for (const event of events) {
    const counts = Object.fromEntries(Object.entries(COUNTERS).map(([counter, field]) => [counter, event[field]]));
    addTotals(totals, event.is_sidechain ? `subagent ${event.agent}` : "main", event.model, counts);
  }
  return totals;
}

function totalsOfSummary(summary) {
  const totals = new Map();
  const agents = [
    ["main", summary.mainAgent],
    ...asList(summary.subagents).map((agent) => [`subagent ${agent?.name}`, agent]),
  ];
  for (const [label, agent] of agents) {
    for (const usage of asList(agent?.modelUsage)) addTotals(totals, label, usage?.model ?? null, usage ?? {});
  }
  return totals;
}

function asList(value) {
  return Array.isArray(value) ? value : [];
}

function firstDifference(fromEvents, fromSummary) {
  for (const key of new Set([...fromEvents.keys(), ...fromSummary.keys()])) {
    const events = fromEvents.get(key) ?? 0;
    const summary = fromSummary.get(key) ?? 0;
    if (events !== summary) return `${key}: events ${events}, summary ${summary}`;
  }
  return null;
}
