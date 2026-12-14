// Claude Code source — walks ~/.claude/projects/<slug>/<session>.jsonl and its
// subagents' <slug>/<session>/subagents/*.jsonl (bug 0004), and the
// same tree under each extra home (plans/018).
//
// The transcripts are append-only, so each file is resumed from a stored
// (inode, byte offset) cursor. We only read whole lines: the byte offset is
// always advanced to the last newline, and a partial trailing line is left for
// the next run.
//
// Dedupe: Claude Code writes one JSONL record per content block, and every
// record of a turn repeats the same `message.usage`. Summing naively overcounts
// output tokens by ~127% and cache-creation by ~121% (measured 2026-09-09).
// Usage is byte-identical across records that share a requestId (0 conflicts
// observed), so the dedupe key is `requestId` ALONE — not (requestId,
// apiBlockIndex). We fall back to `uuid` if a record somehow lacks requestId.
// The one exception: Claude Code 2.1.289 to 2.1.303 wrote a subagent request's
// records while it streamed, with partial output on all but the last, so of a
// request's records the one with the most output tokens gives the event (bug
// 0004).
//
// `model === "<synthetic>"` records (Claude Code's internal pseudo-model, e.g.
// for quota messages) are dropped — they have no price and are not real usage.

import { lstat, readdir, readFile, realpath } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileInHome, homeOf, inputsFor, listInput, wellFormed, wellFormedRead } from "../homes.js";
import { projectRootOf } from "../project.js";
import { relativePath, rootOf } from "../reads-path.js";
import { scanRecord } from "./claude-code-reads.js";
import { NO_CURSORS, readAppendedLines } from "./appended-lines.js";

const HARNESS = "claude-code";

export async function* extractClaudeCode({ store, config, full = false }) {
  // plans/008: file each event under the repository root of its cwd. Applied
  // here, where `config` is in hand, rather than inside parseRecord (which is
  // pure and shared with doctor). projectRootOf is a no-op when the path has no
  // .git ancestor, so pre-008 behaviour is the fallback.
  const detectRoot = config.project?.detectRoot !== false;
  // plans/018: the device's own projects root, then one per extra home.
  for (const input of inputsFor(HARNESS, config)) {
    const home = homeOf(input);
    for (const path of await listInput(input, listTranscripts)) {
      if (input.home) {
        const { project } = input;
        yield* readHomeTranscript({ store, path, full, project, home: input.home, mark: home, detectRoot });
        continue;
      }
      for await (const item of readFileIncremental({ store, path, full, subagent: await subagentOf(path) })) {
        if (item.kind === "read") {
          const runProject = rootOf(item.start, detectRoot) ?? item.project;
          yield finishRead(item, { project: runProject, detectRoot });
          continue;
        }
        if (detectRoot) item.project = projectRootOf(item.project);
        item.home = home;
        yield item;
      }
    }
  }
}

// One transcript of an extra home (plans/018). Its events are filed under the
// home's project: the cwd is a path inside a container and means nothing on
// this device. The content is untrusted, so an event that is not well formed
// is dropped, and a file that cannot be read (no permission, gone since it was
// listed) is given up on — neither may abort the sync of everything else. The
// cursor is only stored after a complete read, so such a file is retried. The
// shape check comes before the dedupe, so a malformed record of a request
// cannot displace its well-formed one (bug 0004).
// `home` is the directory as configured, which its files are held to, `mark` the one an event is marked with.
async function* readHomeTranscript({ store, path, full, project, home, mark, detectRoot }) {
  try {
    const subagent = await subagentOf(path, (file) => fileInHome(home, file));
    for await (const item of readFileIncremental({ store, path, full, accept: wellFormed, subagent })) {
      if (item.kind !== "read") {
        item.project = project;
        item.home = mark;
        yield item;
        continue;
      }
      const read = finishRead(item, { project, detectRoot });
      if (wellFormedRead(read)) yield read;
    }
  } catch {
    // Skipped. doctor's "extra homes" check reads the file the same way
    // (countHomeEvents) and reports the failure.
  }
}

/**
 * How many events a home's transcript holds, read in full the way the
 * extractor reads it (same parser, same dedupe, same shape check) but without
 * a store. Rejects when the file cannot be read. For `doctor`, so that a
 * transcript the extractor gives up on is reported rather than counted.
 */
export async function countHomeEvents(path) {
  const byRequest = new Map();
  for await (const { line } of readAppendedLines({ store: NO_CURSORS, path, full: true })) {
    keepFullest(byRequest, parseRecord(line), wellFormed);
  }
  return byRequest.size;
}

/**
 * Every transcript path under a Claude Code projects root, in readdir order:
 * each session's <session>.jsonl, and each of its subagents'
 * <session>/subagents/*.jsonl (bug 0004), each file once however many paths
 * lead to it. Of those paths, one reached without a symlink is kept, wherever
 * in the root it is listed, so that a file keeps the path its cursor is stored
 * under when an alias of it appears. A missing root is empty, not an error; an
 * unreadable directory is skipped. Shared with `doctor` so it walks the
 * transcripts exactly as the extractor does, rather than keeping its own copy.
 */
export async function listTranscripts(root) {
  let projectDirs;
  try {
    projectDirs = await readdir(root, { withFileTypes: true });
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }

  const byRealPath = new Map(); // a Map keeps the first listing's position on replace
  for (const projectDir of projectDirs) {
    if (!projectDir.isDirectory()) continue;
    for (const listed of await transcriptsOfProject(join(root, projectDir.name))) {
      const real = await realpath(listed.path).catch(() => listed.path);
      const kept = byRealPath.get(real);
      if (!kept || (kept.viaLink && !listed.viaLink)) byRealPath.set(real, listed);
    }
  }
  return [...byRealPath.values()].map((listed) => listed.path);
}

// Only <session>/subagents/ is entered: a session directory also holds
// tool-results/, whose files are output of tools and hold no usage. A session
// that is a symlink is followed; in a home, listInput then keeps only the
// files that really lie in the home. Each path comes with whether a symlink
// below the project directory led to it.
async function transcriptsOfProject(projectPath) {
  let entries;
  try {
    entries = await readdir(projectPath, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = jsonlFilesIn(projectPath, entries, false);
  for (const session of entries) {
    if (!session.isDirectory() && !session.isSymbolicLink()) continue;
    const subagentsPath = join(projectPath, session.name, "subagents");
    try {
      const viaLink = session.isSymbolicLink() || (await lstat(subagentsPath)).isSymbolicLink();
      out.push(...jsonlFilesIn(subagentsPath, await readdir(subagentsPath, { withFileTypes: true }), viaLink));
    } catch {
      // No subagents directory, or one that cannot be read.
    }
  }
  return out;
}

function jsonlFilesIn(directory, entries, directoryViaLink) {
  return entries
    .filter((entry) => entry.name.endsWith(".jsonl"))
    .map((entry) => ({ path: join(directory, entry.name), viaLink: directoryViaLink || entry.isSymbolicLink() }));
}

/**
 * What a subagent's transcript path says of its run: `{ run, role }`, or null
 * for a main transcript. The run is the agent id of the file name, the role the
 * `agentType` of the `agent-<id>.meta.json` beside it. `readable` decides
 * whether the meta file may be read at all (a home's only when it is a file of
 * the home); a missing or unreadable one, or one of another shape, gives no role.
 */
async function subagentOf(path, readable = () => true) {
  if (basename(dirname(path)) !== "subagents") return null;
  const name = basename(path, ".jsonl");
  const run = name.startsWith("agent-") ? name.slice("agent-".length) : name;
  const metaPath = join(dirname(path), `${name}.meta.json`);
  try {
    if (!readable(metaPath)) return { run, role: null };
    const agentType = JSON.parse(await readFile(metaPath, "utf8"))?.agentType;
    return { run, role: typeof agentType === "string" && agentType ? agentType : null };
  } catch {
    return { run, role: null };
  }
}

// What a resume needs of the lines already read: the role of a main session,
// told by its first `agent-setting` record before its first usage event, and
// whether a usage event has been seen. Kept under `watermark:` so that a
// backfill deletes it with the cursors, and valid only for the cursor it was
// stored with: any other cursor reads the file again from its start, which is
// safe since every key is the harness's own id.
const contextKey = (path) => `watermark:${HARNESS}:${path}`;

// `cwd` is the first working directory the transcript records, where the run
// started, and `pending` the calls of the read tool still without a result.
const freshContext = () => ({ role: null, usageSeen: false, cwd: null, pending: {} });

/**
 * A read as the transcript gives it, filed under `project` with its path
 * relative to the run's project directory, the root of the working directory
 * the run started in.
 */
function finishRead(read, { project, detectRoot }) {
  return { ...read, project, path: relativePath(rootOf(read.start, detectRoot), read.path) };
}

function storedContext(store, path) {
  const cursor = store.getFileCursor(path);
  const raw = store.getKV(contextKey(path));
  if (!cursor || !raw) return null;
  try {
    const saved = JSON.parse(raw);
    return saved.inode === cursor.inode && saved.offset === cursor.offset ? saved.context : null;
  } catch {
    return null;
  }
}

// One line's effect on the context, and the reads its results complete. A line
// is parsed again only when it can matter: the first working directory is
// still unknown, it may name the agent, or it holds a call or result of a tool.
function observe(context, line, parsed) {
  if (parsed) context.usageSeen = true;
  const wantsCwd = context.cwd === null && line.includes('"cwd"');
  const wantsRole = !context.usageSeen && context.role === null && line.includes('"agent-setting"');
  const wantsRead = line.includes('"Read"') || line.includes('"tool_result"');
  if (!wantsCwd && !wantsRole && !wantsRead) return [];
  let record;
  try {
    record = JSON.parse(line);
  } catch {
    return []; // Not JSON: ignored like any other line.
  }
  if (!record || typeof record !== "object") return [];
  if (wantsCwd && typeof record.cwd === "string" && record.cwd) context.cwd = record.cwd;
  if (wantsRole && record.type === "agent-setting" && typeof record.agentSetting === "string" && record.agentSetting) {
    context.role = record.agentSetting;
  }
  return scanRecord(record, context.pending).filter((outcome) => outcome.outcome === "read");
}

// `accept` decides which events may take part in the dedupe at all. `subagent`
// is { run, role } of a subagent's transcript, null for a main one.
async function* readFileIncremental({ store, path, full, accept = acceptAll, subagent = null }) {
  // Dedupe within this batch. Cross-run dupes (a turn split across two syncs)
  // are caught by the idempotent PK upsert downstream, and a fuller record read
  // on a later run updates the stored event. An unterminated last line is parsed
  // too: it gives an event only when it already is a whole record.
  const byRequest = new Map();
  // The cursor is held until the events are handed out: a caller that stops
  // before the last one leaves the file to be read again.
  let storeCursor = () => {};
  const resumed = full ? null : storedContext(store, path);
  const context = resumed ?? freshContext();
  const heldStore = {
    getFileCursor: (file) => (resumed ? store.getFileCursor(file) : null),
    // The line reader discards a cursor of another file or past the end of this one, and the context goes with it.
    startedFrom: (offset) => offset === 0 && Object.assign(context, freshContext()),
    setFileCursor: (file, cursor) =>
      (storeCursor = () => {
        store.setFileCursor(file, cursor);
        store.setKV(contextKey(file), JSON.stringify({ inode: cursor.inode, offset: cursor.offset, context }));
      }),
  };
  const reads = [];
  for await (const { line } of readAppendedLines({ store: heldStore, path, full })) {
    const parsed = parseRecord(line);
    reads.push(...observe(context, line, parsed));
    keepFullest(byRequest, parsed, accept);
  }
  const owner = (run) => (subagent ? { ...subagent } : { run, role: context.role });
  for (const rec of byRequest.values()) yield { ...rec.event, ...owner(rec.event.run) };
  for (const read of reads) {
    yield {
      kind: "read",
      harness: HARNESS,
      session_id: read.session_id,
      call_id: read.call_id,
      ...owner(read.session_id),
      ts: read.ts,
      project: read.cwd,
      start: context.cwd,
      path: read.path,
      whole: read.whole,
      chars: read.chars,
    };
  }
  storeCursor();
}

// Dedupe within a batch, keeping per request the accepted record with the most
// output tokens, reasoning included, and the first of equally full ones. A Map
// keeps the order in which requests first appear when a record is replaced.
function keepFullest(byRequest, rec, accept) {
  if (!rec || !accept(rec.event)) return;
  const kept = byRequest.get(rec.dedupeKey);
  if (kept && outputOf(kept) >= outputOf(rec)) return;
  byRequest.set(rec.dedupeKey, rec);
}

function acceptAll() {
  return true;
}

function outputOf(rec) {
  return rec.event.output_tokens + rec.event.reasoning_tokens;
}

/**
 * Everything the extractor knows about one transcript line, WITHOUT the dedupe
 * step: `{ dedupeKey, model, usage, event }`, or null for a line it would
 * ignore (blank, bad JSON, non-assistant, no usage, `<synthetic>`, or no
 * requestId/uuid to dedupe on). Exported so `doctor` reads a record exactly the
 * way the extractor does, instead of re-implementing the parse and drifting
 * from it (review finding C7).
 *
 * Never throws. A line is whatever was written to the file, and "a line it
 * would ignore" includes one whose values cannot even be coerced (a token
 * count that is an object without a usable toString, say). Were that to throw,
 * the one line would end the read of the file, and for the device's own file
 * the sync — on every run, since the line stays where it is.
 */
export function parseRecord(line) {
  try {
    return parseRecordUnguarded(line);
  } catch {
    return null;
  }
}

function parseRecordUnguarded(line) {
  if (!line.trim()) return null;
  let rec;
  try {
    rec = JSON.parse(line);
  } catch {
    return null;
  }
  // Valid JSON need not be a record: `null`, a number, a string.
  if (!rec || typeof rec !== "object" || rec.type !== "assistant") return null;
  const msg = rec.message;
  if (!msg || typeof msg !== "object" || !msg.usage || typeof msg.usage !== "object") return null;
  if (msg.model === "<synthetic>") return null;
  if (msg.model != null && typeof msg.model !== "string") return null;

  const dedupeKey = rec.requestId || rec.uuid;
  if (!dedupeKey) return null;

  const u = msg.usage;
  const thinking = u.output_tokens_details?.thinking_tokens ?? 0;
  const outputTotal = u.output_tokens ?? 0;
  // Normalize: output_tokens excludes reasoning for every harness.
  const output = Math.max(0, outputTotal - thinking);

  const cc = u.cache_creation || {};
  const cw1h = cc.ephemeral_1h_input_tokens ?? 0;
  const cw5m = cc.ephemeral_5m_input_tokens ?? 0;
  // If the TTL breakdown is missing, fall back to the flat total as 5m.
  const cwFlat = u.cache_creation_input_tokens ?? 0;
  const haveBreakdown = "cache_creation" in u;

  const provider = providerOf(msg.model);

  const event = {
    harness: HARNESS,
    session_id: rec.sessionId || rec.session_id,
    message_id: dedupeKey,
    ts: rec.timestamp,
    provider,
    model: msg.model,
    agent: rec.attributionSkill || null,
    project: rec.cwd || null,
    git_branch: rec.gitBranch || null,
    is_sidechain: Boolean(rec.isSidechain),
    // A main session is its own run. A subagent's transcript overrides both,
    // and the role of a main session comes from its first agent-setting record.
    run: rec.sessionId || rec.session_id,
    role: null,
    input_tokens: u.input_tokens ?? 0,
    output_tokens: output,
    reasoning_tokens: thinking,
    cache_read_tokens: u.cache_read_input_tokens ?? 0,
    cache_write_5m_tokens: haveBreakdown ? cw5m : cwFlat,
    cache_write_1h_tokens: haveBreakdown ? cw1h : 0,
  };
  return { dedupeKey, model: msg.model, usage: u, event };
}

export function providerOf(model) {
  if (!model) return null;
  if (model.startsWith("claude-")) return "anthropic";
  if (model.startsWith("gpt-") || model.startsWith("o1") || model.startsWith("o3"))
    return "openai";
  return "anthropic"; // Claude Code default
}
