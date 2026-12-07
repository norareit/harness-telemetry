// Junie CLI source: reads ~/.junie/sessions/<session>/events.jsonl, and the
// same tree under each extra home (feature 0001).
//
// events.jsonl is append-only. A `SessionA2uxEvent` line whose agentEvent is an
// `LlmResponseMetadataEvent` is one LLM response, with one event per entry of
// its `modelUsage`. A response has no id, so the key is the byte offset of its
// line and the entry's index. summary.json holds per-agent totals, which serve
// as doctor's check rather than as the source.
//
// The time of an event is its line's `timestampMs`. createdAt and projectDir of
// a session come from its summary.json, else from <root>/index.jsonl, and a
// session without createdAt is left unread.
//
// inputTokens excludes cache reads and cache writes. Junie reports no reasoning
// count and no cache TTL, so writes count as 5-minute ones. Its own `cost` is
// not stored. It routes every model through its own provider, so the provider
// is the model's vendor, read from the name.

import { lstat, readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileInHome, inputsFor, wellFormed } from "../homes.js";
import { projectRootOf } from "../project.js";
import { NO_CURSORS, readAppendedLines } from "./appended-lines.js";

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

// Junie's counters, in a response and in a summary, and the field of each.
const COUNTERS = {
  inputTokens: "input_tokens",
  cacheInputTokens: "cache_read_tokens",
  cacheCreateTokens: "cache_write_5m_tokens",
  outputTokens: "output_tokens",
};

function tokensOf(usage) {
  return Object.fromEntries(Object.entries(COUNTERS).map(([counter, field]) => [field, usage?.[counter] ?? 0]));
}

/**
 * The events of one line of events.jsonl, one per `modelUsage` entry, or null
 * for a line that is not a response. `project` is the raw projectDir. Shared
 * with `doctor`.
 *
 * Never throws, for the reason parseRecord of the Claude Code source does not.
 */
export function parseResponseLine(line, session) {
  const record = responseRecord(line);
  try {
    return record && responseEvents(record, session);
  } catch {
    return null;
  }
}

// A line that is a response, whether or not it has the shape to give events:
// doctor tells one that lacks it apart from no response.
function responseRecord(line) {
  try {
    const record = JSON.parse(line);
    const isResponse =
      record?.kind === "SessionA2uxEvent" && record.event?.agentEvent?.kind === "LlmResponseMetadataEvent";
    return isResponse ? record : null;
  } catch {
    return null;
  }
}

// The time of a line as an ISO string, or null without a finite `timestampMs`
// that a date can hold.
function timeOf({ timestampMs }) {
  const time = new Date(Number.isFinite(timestampMs) ? timestampMs : NaN);
  return Number.isNaN(time.getTime()) ? null : time.toISOString();
}

function responseEvents(record, { sessionId, offset, projectDir }) {
  const { agent, modelUsage } = record.event.agentEvent;
  if (!Array.isArray(modelUsage) || typeof agent?.name !== "string" || typeof agent.kind !== "string") return null;
  const ts = timeOf(record);
  if (!ts) return null;

  return modelUsage.flatMap((usage, index) => {
    // An array or an empty object has no model name either.
    if (typeof usage?.model !== "string" || !usage.model) return [];
    return {
      harness: HARNESS,
      session_id: sessionId,
      message_id: `${offset}:${index}`,
      ts,
      provider: providerFromModel(usage.model),
      model: usage.model,
      agent: agent.name,
      project: projectDir,
      git_branch: null,
      is_sidechain: agent.kind !== "MainAgent",
      ...tokensOf(usage),
      reasoning_tokens: 0,
      cache_write_1h_tokens: 0,
    };
  });
}

/**
 * Every session directory under a sessions root, as `{ sessionId, dir,
 * eventsPath, fileId }` in readdir order, each once however many paths, through
 * symlinks or hard links, lead to its events.jsonl. Of those paths, one reached
 * without a symlink is kept, so that a file keeps the path its cursor is stored
 * under. `fileId` is the device and inode of events.jsonl, and both are null for
 * a session without one, which has nothing to read but may have a summary. A
 * missing root is empty, not an error. Shared with `doctor`.
 */
export async function listSessions(root) {
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }

  const byIdentity = new Map(); // a Map keeps the first listing's position on replace
  for (const entry of entries) {
    if (!entry.name.startsWith("session-") || !(entry.isDirectory() || entry.isSymbolicLink())) continue;
    const listed = await listedSession(root, entry);
    if (!listed) continue;
    const kept = byIdentity.get(listed.identity);
    if (!kept || (kept.viaLink && !listed.viaLink)) byIdentity.set(listed.identity, listed);
  }
  return [...byIdentity.values()].map((listed) => listed.session);
}

// One entry of a sessions root, with what tells two paths to it apart, or null
// for a link that leads nowhere.
async function listedSession(root, entry) {
  const dir = join(root, entry.name);
  const session = { sessionId: entry.name, dir, eventsPath: null, fileId: null };
  const log = join(dir, "events.jsonl");
  try {
    const fileId = await identityOf(log);
    const viaLink = entry.isSymbolicLink() || (await lstat(log)).isSymbolicLink();
    return { session: { ...session, eventsPath: log, fileId }, viaLink, identity: fileId };
  } catch {
    // No events.jsonl, or a directory that cannot be entered.
  }
  try {
    return { session, viaLink: entry.isSymbolicLink(), identity: await identityOf(dir) };
  } catch {
    return null;
  }
}

// Which file a path leads to. bigint, as an inode need not fit in a number.
async function identityOf(path) {
  const { dev, ino } = await stat(path, { bigint: true });
  return `${dev}:${ino}`;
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
  for (const { session, index, input } of await sessionsToRead(config)) {
    yield* sessionEvents({ store, full, session, index, input, detectRoot });
  }
}

// Every events.jsonl to read, with the input it belongs to. A file has one
// resume point across inputs too: the first input to reach it keeps it.
async function sessionsToRead(config) {
  const found = [];
  for (const input of inputsFor(HARNESS, config)) {
    const index = await readIndex(input.path, input.home);
    const sessions = await sessionsOf(input);
    found.push(...sessions.map((session) => ({ session, index, input })));
  }
  const claimed = new Set();
  return found.filter(({ session }) => {
    if (claimed.has(session.fileId)) return false;
    claimed.add(session.fileId);
    return true;
  });
}

async function* sessionEvents({ store, full, session, index, input, detectRoot }) {
  const meta = await sessionMeta(session, index, input.home);
  // A session without createdAt is left unread, so that its cursor does not
  // pass responses of a session not yet named anywhere, nor are they stored
  // under no project.
  if (meta.createdAt === null) return;
  const events = newEvents({ store, full, session, meta });
  if (input.home) {
    yield* homeEvents(events, input.project);
    return;
  }
  for await (const event of events) {
    if (detectRoot) event.project = projectRootOf(event.project);
    yield event;
  }
}

// The sessions with an events.jsonl to read for one input. In a home only files
// that really are in it are read, and a root that cannot be listed is skipped.
async function sessionsOf(input) {
  let sessions;
  try {
    sessions = await listSessions(input.path);
  } catch (err) {
    if (!input.home) throw err;
    return [];
  }
  const logged = sessions.filter((session) => session.eventsPath);
  return input.home ? logged.filter((session) => fileInHome(input.home, session.eventsPath)) : logged;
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

/**
 * How many events a home's session gives, and their model names, read in full
 * the way the extractor reads it. Rejects when events.jsonl cannot be read. For
 * `doctor`.
 */
export async function summarizeHomeSession(session, meta) {
  const summary = { events: 0, models: new Set() };
  for await (const event of newEvents({ store: NO_CURSORS, full: true, session, meta })) {
    if (meta.createdAt === null || !wellFormed(event)) continue;
    summary.events++;
    summary.models.add(event.model);
  }
  return summary;
}

/**
 * Every session under a root read in full, as the extractor reads it, and held
 * against the totals of its summary.json, per agent and model. For `doctor`.
 *
 * `responses` counts response lines, `models` is the set of model names, and
 * each of `mismatches` names its session. A session with responses but no
 * creation time is one the sync leaves unread: it is counted and not compared.
 * A response line without a time is a mismatch even when the totals agree. A
 * session without events.jsonl has no responses.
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
    const events = responses.flatMap((response) => response.events);
    for (const { model } of events) if (model) result.models.add(model);
    result.responses += responses.length;
    if (responses.length && meta.createdAt === null) {
      result.withoutCreatedAt++;
      continue;
    }
    const summary = await readSummary(session, null);
    if (!summary) {
      if (responses.length) result.withoutSummary++;
      continue;
    }
    const untimed = responses.filter((response) => !response.timed).length;
    const difference = untimed
      ? `${untimed} response lines without a time`
      : firstDifference(totalsOfEvents(events), totalsOfSummary(summary));
    if (difference) result.mismatches.push(`${session.sessionId}: ${difference}`);
  }
  return result;
}

// Each response line of a session: whether it has a time, and its events.
async function readResponses(session, meta) {
  if (!session.eventsPath) return [];
  const out = [];
  const lines = readAppendedLines({ store: NO_CURSORS, path: session.eventsPath, full: true });
  for await (const { line, offset, complete } of lines) {
    const record = complete && responseRecord(line);
    if (!record) continue;
    const events = parseResponseLine(line, { sessionId: session.sessionId, offset, ...meta }) ?? [];
    out.push({ timed: timeOf(record) !== null, events });
  }
  return out;
}

// Totals as a map from `<agent> <model> <counter>` to a sum. The main agent is
// "main" whatever it is called, as the summary keeps it apart from subagents.
function addTotals(totals, agent, model, tokens) {
  for (const field of Object.values(COUNTERS)) {
    const key = `${agent} ${model} ${field}`;
    totals.set(key, (totals.get(key) ?? 0) + (Number(tokens[field]) || 0));
  }
}

function totalsOfEvents(events) {
  const totals = new Map();
  for (const event of events) {
    addTotals(totals, event.is_sidechain ? `subagent ${event.agent}` : "main", event.model, event);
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
    for (const usage of asList(agent?.modelUsage)) addTotals(totals, label, usage?.model ?? null, tokensOf(usage));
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
