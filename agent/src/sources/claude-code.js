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

import { createReadStream } from "node:fs";
import { lstat, readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileInHome, inputsFor, wellFormed } from "../homes.js";
import { projectRootOf } from "../project.js";

const HARNESS = "claude-code";

export async function* extractClaudeCode({ store, config, full = false }) {
  // plans/008: file each event under the repository root of its cwd. Applied
  // here, where `config` is in hand, rather than inside parseRecord (which is
  // pure and shared with doctor). projectRootOf is a no-op when the path has no
  // .git ancestor, so pre-008 behaviour is the fallback.
  const detectRoot = config.project?.detectRoot !== false;
  // plans/018: the device's own projects root, then one per extra home.
  for (const input of inputsFor(HARNESS, config)) {
    for (const path of await transcriptsOf(input)) {
      if (input.home) {
        yield* readHomeTranscript({ store, path, full, project: input.project });
        continue;
      }
      for await (const ev of readFileIncremental({ store, path, full })) {
        if (detectRoot) ev.project = projectRootOf(ev.project);
        yield ev;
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
async function* readHomeTranscript({ store, path, full, project }) {
  try {
    for await (const ev of readFileIncremental({ store, path, full, accept: wellFormed })) {
      ev.project = project;
      yield ev;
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
  const rl = createInterface({
    input: createReadStream(path, { encoding: "utf8" }),
    crlfDelay: Infinity,
  });
  const byRequest = new Map();
  for await (const line of rl) keepFullest(byRequest, parseRecord(line), wellFormed);
  return byRequest.size;
}

// The transcripts to read for one input. A home's content is untrusted
// (plans/018): only regular files that really are inside the home are read, and
// a projects root that cannot be listed is skipped rather than failing the sync.
async function transcriptsOf(input) {
  if (!input.home) return listTranscripts(input.path);
  let paths;
  try {
    paths = await listTranscripts(input.path);
  } catch {
    return [];
  }
  return paths.filter((path) => fileInHome(input.home, path));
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
// that is a symlink is followed; in a home, transcriptsOf then keeps only the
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

// `accept` decides which events may take part in the dedupe at all.
async function* readFileIncremental({ store, path, full, accept = acceptAll }) {
  const st = await stat(path);
  const cursor = full ? null : store.getFileCursor(path);

  let startOffset = 0;
  if (cursor && cursor.inode === st.ino && cursor.offset <= st.size) {
    startOffset = cursor.offset;
  }
  if (startOffset === st.size) return; // nothing new

  const stream = createReadStream(path, { start: startOffset, encoding: "utf8" });
  const rl = createInterface({ input: stream, crlfDelay: Infinity });

  // Dedupe within this batch. Cross-run dupes (a turn split across two syncs)
  // are caught by the idempotent PK upsert downstream, and a fuller record read
  // on a later run updates the stored event.
  const byRequest = new Map();
  let consumed = startOffset;
  let pendingLineBytes = 0;

  for await (const line of rl) {
    // +1 for the newline that readline stripped.
    const lineBytes = Buffer.byteLength(line, "utf8") + 1;
    pendingLineBytes = lineBytes;

    keepFullest(byRequest, parseRecord(line), accept);
    consumed += lineBytes;
  }
  for (const rec of byRequest.values()) yield rec.event;

  // If the file does not end in a newline, the last "line" may be a partial
  // record still being written. Roll the cursor back to before it.
  const endsWithNewline = await fileEndsWithNewline(path, st.size);
  let finalOffset = consumed;
  if (!endsWithNewline && pendingLineBytes > 0) {
    finalOffset = consumed - pendingLineBytes;
  }
  finalOffset = Math.min(finalOffset, st.size);

  store.setFileCursor(path, {
    inode: st.ino,
    offset: finalOffset,
    size: st.size,
  });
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

async function fileEndsWithNewline(path, size) {
  if (size === 0) return true;
  return new Promise((resolve, reject) => {
    const s = createReadStream(path, { start: size - 1, end: size - 1 });
    let byte = null;
    s.on("data", (c) => (byte = c[0]));
    s.on("end", () => resolve(byte === 0x0a));
    s.on("error", reject);
  });
}
