// Extra homes (plans/018) — the one place that turns config into things to read.
//
// The agent reads the harness files of the user who runs it (`sources`). A
// harness that runs with another home — in a container whose home is mounted
// from the host, under a second CLAUDE_CONFIG_DIR, in a directory synced from
// another machine — is listed under `homes`, and every event from such a home
// is filed under one project name: its working directories are paths that mean
// nothing on this device.
//
// A home may be written by a sandboxed agent, so its content is untrusted. The
// sandbox can write only inside its own home, which makes a symlink its one way
// to have the agent read a file it cannot touch itself (the user's own
// transcripts, another home's database). Hence the rule: a file is read from a
// home only when its REAL path lies inside that home, and it is a regular file.

import nodeFs from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve, sep } from "node:path";
import { expandHome } from "./config.js";

// Where each harness keeps its files, relative to a home.
const LAYOUT = {
  "claude-code": [".claude", "projects"],
  opencode: [".local", "share", "opencode", "opencode.db"],
  junie: [".junie", "sessions"],
  codex: [".codex", "sessions"],
  antigravity: [".gemini", "antigravity-cli"],
};

const OWN_DEFAULT = {
  "claude-code": (src) => src.root || "~/.claude/projects",
  opencode: (src) => src.db || "~/.local/share/opencode/opencode.db",
  junie: (src) => src.root || "~/.junie/sessions",
  codex: (src) => src.root || "~/.codex/sessions",
  antigravity: (src) => src.root || "~/.gemini/antigravity-cli",
};

/** The path of one harness's input (a directory or a database) under a home. */
export function homeInputPath(harness, home) {
  return join(home, ...LAYOUT[harness]);
}

/**
 * Resolve the `homes` config entries to directories.
 *
 * `~` is expanded, and a path segment that is exactly `*` matches every
 * directory at that level (a symlink to a directory is not one). An entry
 * without `*` is returned whether or not it exists, so `doctor` can report it
 * missing; an entry with `*` yields only directories that are there.
 *
 * A directory named twice — by two entries, or by an entry and a symlink to it
 * in another — is returned once, as the FIRST entry in the config names it.
 *
 * @returns {{home: string, project: string}[]} sorted by path. `project` is
 *   the entry's expanded override, or the home directory's own name. The
 *   override `*` is the name of the directory the first `*` of `home` matched.
 */
export function expandHomes(entries, { fs = nodeFs } = {}) {
  return byPath(homesInConfigOrder(entries, fs), (h) => h.home);
}

// Precedence is settled here, in config order, and sorting is left to the
// callers: sorting first would let an alias lose to its target merely because
// of its spelling. Within one entry the matches of a `*` are in path order.
// The project of every home is set here, so this is where `project: "*"` is
// resolved (unit 0026), for the events and the labels alike.
function homesInConfigOrder(entries, fs) {
  const out = [];
  const seen = new Set();
  for (const entry of entries || []) {
    if (!entry || typeof entry.home !== "string" || !entry.home) continue;
    for (const { path, matched } of byPath(expandPattern(entry.home, fs), (match) => match.path)) {
      const real = realOrSame(fs, path);
      if (seen.has(real)) continue;
      seen.add(real);
      out.push({ home: path, project: projectOf(entry.project, path, matched) });
    }
  }
  return out;
}

function projectOf(override, home, matched) {
  if (override === "*" && matched !== undefined) return matched;
  return override ? expandHome(override) : basename(home);
}

function byPath(list, key) {
  return [...list].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
}

/**
 * The home an input of `inputsFor` is read from (unit 0022): its real path, and for the device's own input that of
 * the user's home, also where `sources` points elsewhere. It comes from the configuration, never from a file.
 */
export function homeOf(input, { fs = nodeFs } = {}) {
  return realOrSame(fs, input.home ?? homedir());
}

/**
 * What one harness reads: first the device's own input (`project: null`, so
 * the repository-root rule applies), then one per home, sorted by path.
 *
 * An input whose real path equals that of an earlier one is left out. Earlier
 * means: the device's own, then the homes in CONFIG order — two distinct homes
 * can reach one file (a home inside another, linking to its database), and the
 * entry configured first is the one that keeps it. Otherwise an OpenCode
 * database reached twice would be read again under a second watermark key and
 * its events re-filed under the other name. A path that does not exist is
 * compared as written.
 *
 * A home's input that is there but not really inside its home is left out
 * BEFORE that comparison, so it can never claim a real path. Were it compared
 * first, home `a` linking its database to home `b`'s would take `b`'s place as
 * the duplicate and then be refused by the extractor — and neither would be
 * read: a sandbox could switch off another project's telemetry.
 *
 * @returns {{path: string, project: string|null, home: string|null}[]}
 */
export function inputsFor(harness, config, { fs = nodeFs } = {}) {
  const own = OWN_DEFAULT[harness](config.sources?.[harness] || {});
  const seen = new Set([realOrSame(fs, expandHome(own))]);
  const fromHomes = [];
  for (const { home, project } of homesInConfigOrder(config.homes, fs)) {
    const path = homeInputPath(harness, home);
    if (present(fs, path) && !insideHome(home, path, { fs })) continue;
    const real = realOrSame(fs, path);
    if (seen.has(real)) continue;
    seen.add(real);
    fromHomes.push({ path, project, home });
  }
  return [{ path: expandHome(own), project: null, home: null }, ...byPath(fromHomes, (i) => i.path)];
}

/**
 * Whether `path` really is in `home`: its real path (every symlink followed)
 * is the home's real path or lies under it. False when either cannot be
 * resolved.
 */
export function insideHome(home, path, { fs = nodeFs } = {}) {
  try {
    const h = fs.realpathSync(home);
    const p = fs.realpathSync(path);
    return p === h || p.startsWith(h.endsWith(sep) ? h : h + sep);
  } catch {
    return false;
  }
}

/**
 * Whether `path` may be read as a file of `home`: inside it, and a regular
 * file. A directory or a FIFO with a transcript's name would fail or block the
 * read.
 */
export function fileInHome(home, path, { fs = nodeFs } = {}) {
  if (!insideHome(home, path, { fs })) return false;
  try {
    return fs.statSync(path).isFile();
  } catch {
    return false;
  }
}

/**
 * Whether a home's SQLite database may be opened: the database is a file of
 * the home, and so are the `-wal` and `-shm` files beside it when they exist —
 * SQLite opens those too.
 */
export function databaseInHome(home, dbPath, { fs = nodeFs } = {}) {
  if (!fileInHome(home, dbPath, { fs })) return false;
  for (const suffix of ["-wal", "-shm"]) {
    const side = dbPath + suffix;
    if (present(fs, side) && !fileInHome(home, side, { fs })) return false;
  }
  return true;
}

/**
 * What `list` finds under one input of `inputsFor`. In a home only what really
 * is a file of that home, by the path `pathOf` gives, is kept, and a root that
 * cannot be listed gives nothing rather than ending the sync.
 */
export async function listInput(input, list, pathOf = (path) => path) {
  if (!input.home) return list(input.path);
  let found;
  try {
    found = await list(input.path);
  } catch {
    return [];
  }
  return found.filter((item) => fileInHome(input.home, pathOf(item)));
}

/**
 * A home's events, filed under its project and marked with the home. Its content is untrusted: an event
 * that is not well formed is dropped, and a file that cannot be read is given
 * up on without ending the sync, its cursor not stored. doctor's "extra homes"
 * check reports such a file.
 */
export async function* homeEvents(events, input) {
  const home = homeOf(input);
  try {
    for await (const event of events) {
      if (!wellFormed(event)) continue;
      event.project = input.project;
      event.home = home;
      yield event;
    }
  } catch {
    // Skipped.
  }
}

const TOKEN_FIELDS = [
  "input_tokens",
  "output_tokens",
  "reasoning_tokens",
  "cache_read_tokens",
  "cache_write_5m_tokens",
  "cache_write_1h_tokens",
];
// provider and model are indexed together in Postgres, agent and git_branch
// are not: see the bounds below.
// `run` is indexed too, with the session and the harness (migration 003).
const INDEXED_LABELS = ["provider", "model", "run"];
const PLAIN_LABELS = ["agent", "git_branch", "role"];

// Bounds on what a home may put in an event. They are far beyond anything a
// harness writes, and exist because of what lies downstream: Postgres refuses a
// NUL in text, a key too long for its index, a cost beyond numeric(14,6) and a
// timestamp outside its range — and rows are shipped in batches, so one refused
// row blocks the shipment of all the others, on every run. A lone surrogate is
// refused here as well: it is sent as U+FFFD, so two different ids can arrive
// as one key, and Postgres rejects a batch that upserts the same key twice.
//
// The text bounds are in UTF-8 BYTES, which is what Postgres stores and what
// its limit on an index row (2704 bytes) counts; a JavaScript string's length
// counts UTF-16 units, and one of those can be three bytes. Every indexed
// column gets the same bound, so the widest index over home-supplied text —
// the primary key (harness, session_id, message_id), or (provider, model) —
// stays under a quarter of that limit. `project` and `device` are indexed too,
// but come from this device's config, not from the home.
const MAX_INDEXED_BYTES = 200;
const MAX_LABEL_BYTES = 500;
const MAX_TOKENS = 1e9; // per counter, for one API response
const MIN_TS = Date.UTC(2000, 0, 1);
const MAX_TS = Date.UTC(2100, 0, 1);

/**
 * Whether an event extracted from a home has the shape, and stays within the
 * bounds, the rest of the pipeline assumes: short text ids, a plausible
 * timestamp, text-or-null labels and token counts that are non-negative whole
 * numbers. The parsers were written for files the harnesses themselves
 * produce; a home's file may hold anything, and one event the pricing, the
 * store or Postgres refuses would stop the sync or the shipment for everything
 * else. Such an event is dropped instead. Never throws.
 */
export function wellFormed(ev) {
  if (!ev || typeof ev !== "object") return false;
  if (!text(ev.session_id, MAX_INDEXED_BYTES) || !ev.session_id) return false;
  if (!text(ev.message_id, MAX_INDEXED_BYTES) || !ev.message_id) return false;
  if (typeof ev.ts !== "string" && typeof ev.ts !== "number") return false;
  const ts = new Date(ev.ts).getTime();
  if (!(ts >= MIN_TS && ts < MAX_TS)) return false;
  for (const f of INDEXED_LABELS) if (ev[f] != null && !text(ev[f], MAX_INDEXED_BYTES)) return false;
  for (const f of PLAIN_LABELS) if (ev[f] != null && !wellFormedLabel(ev[f])) return false;
  for (const f of TOKEN_FIELDS) {
    if (!Number.isSafeInteger(ev[f]) || ev[f] < 0 || ev[f] > MAX_TOKENS) return false;
  }
  return true;
}

const MAX_PATH_BYTES = 4096;
const MAX_CHARS = 1e9;

/** Whether a value is fit to be a label that is not indexed, as `agent` and `role`. */
export function wellFormedLabel(value) {
  return text(value, MAX_LABEL_BYTES);
}

/** The same bounds for a read of a home (feature 0012); `project` is the home's. */
export function wellFormedRead(read) {
  if (!read || typeof read !== "object") return false;
  for (const field of ["session_id", "call_id"]) {
    if (!read[field] || !text(read[field], MAX_INDEXED_BYTES)) return false;
  }
  if (read.run != null && !text(read.run, MAX_INDEXED_BYTES)) return false;
  if (read.role != null && !wellFormedLabel(read.role)) return false;
  if (!read.path || !text(read.path, MAX_PATH_BYTES)) return false;
  if (!Number.isSafeInteger(read.chars) || read.chars < 0 || read.chars > MAX_CHARS) return false;
  if (typeof read.whole !== "boolean") return false;
  if (typeof read.ts !== "string" && typeof read.ts !== "number") return false;
  const ts = new Date(read.ts).getTime();
  return ts >= MIN_TS && ts < MAX_TS;
}

/**
 * The bounds of a label from an extra home's trace (unit 0022). Its project comes from the configuration, so the
 * bound of a path is on the one the line names.
 */
export function wellFormedUnitLabel(label) {
  if (!text(label.session_id, MAX_INDEXED_BYTES)) return false;
  if (![label.unit, label.role].every(wellFormedLabel)) return false;
  if (label.variant != null && !wellFormedLabel(label.variant)) return false;
  if (!text(label.logged_project, MAX_PATH_BYTES)) return false;
  const ts = new Date(label.ts).getTime();
  return ts >= MIN_TS && ts < MAX_TS;
}

function text(v, maxBytes) {
  // The length test first: it is cheap, and bytes are never fewer than units.
  return (
    typeof v === "string" &&
    v.length <= maxBytes &&
    v.isWellFormed() &&
    !v.includes("\u0000") &&
    Buffer.byteLength(v, "utf8") <= maxBytes
  );
}

// One `homes` path to the directories it names. Literal segments before the
// first `*` are taken as written; after it, only what exists is kept.
function expandPattern(pattern, fs) {
  let dirs = [{ path: sep }];
  let globbed = false;
  for (const seg of resolve(expandHome(pattern)).split(sep).filter(Boolean)) {
    const next = [];
    for (const { path, matched } of dirs) {
      if (seg === "*") {
        for (const name of subdirectories(fs, path)) next.push({ path: join(path, name), matched: matched ?? name });
      } else if (!globbed || isDirectory(fs, join(path, seg))) {
        next.push({ path: join(path, seg), matched });
      }
    }
    if (seg === "*") globbed = true;
    dirs = next;
  }
  return dirs;
}

/** The names of the directories in `dir`, as `*` matches them; none where `dir` cannot be listed. */
export function subdirectories(fs, dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
}

// lstat, not stat: a symlink to a directory is not a match.
function isDirectory(fs, path) {
  try {
    return fs.lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

// Whether a directory entry is there at all, a dangling symlink included.
function present(fs, path) {
  try {
    fs.lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

/** The real path of `path`, or `path` as written when it cannot be resolved. */
export function realOrSame(fs, path) {
  try {
    return fs.realpathSync(path);
  } catch {
    return path;
  }
}
