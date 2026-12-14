// Shared test helpers. No test reads the real ~/.cache, ~/.claude, ~/.codex,
// ~/.gemini, ~/.junie, ~/.local/share/opencode or the real config. Each is given a
// synthetic table object or pointed at a fixture through HARNESS_USAGE_CONFIG /
// HARNESS_USAGE_DATA_DIR.

import {
  appendFileSync, mkdtempSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync, rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { DatabaseSync } from "node:sqlite";

const HERE = dirname(fileURLToPath(import.meta.url));
export const CLI = join(HERE, "..", "src", "cli.js");
export const FIXTURE_MODELS = join(HERE, "fixtures", "models.json");

/**
 * Build a models.json-shaped object from a flat { "provider/model": cost } map,
 * so each test's rate card stays visible in the test itself. The provider is
 * the first path segment; the rest is the model key (matching buildIndex).
 */
export function table(entries) {
  const out = {};
  for (const [key, cost] of Object.entries(entries)) {
    const slash = key.indexOf("/");
    const provider = key.slice(0, slash);
    const model = key.slice(slash + 1);
    out[provider] ??= { models: {} };
    out[provider].models[model] = { cost };
  }
  return out;
}

/** A canonical event with every token count at 0. Override anything. */
export function event(overrides = {}) {
  return {
    harness: "claude-code",
    device: "testdev",
    session_id: "s1",
    message_id: "m1",
    ts: "2026-09-01T10:00:00Z",
    provider: "anthropic",
    model: "claude-sonnet-5",
    agent: null,
    project: "/p",
    git_branch: null,
    is_sidechain: false,
    input_tokens: 0,
    output_tokens: 0,
    reasoning_tokens: 0,
    cache_read_tokens: 0,
    cache_write_5m_tokens: 0,
    cache_write_1h_tokens: 0,
    ...overrides,
  };
}

/**
 * A throwaway working area: its own data dir, config file and Claude Code
 * transcript tree, plus a `run` that spawns the real CLI against them. Nothing
 * touches the user's home.
 */
export function scratch() {
  // The real path, as the agent names a home, also where the temporary directory is a link.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "harness-usage-")));
  const dataDir = join(dir, "data");
  const configPath = join(dir, "config.json");
  const ccRoot = join(dir, "cc");
  mkdirSync(join(ccRoot, "proj"), { recursive: true });
  const junieRoot = join(dir, "junie");
  const codexRoot = join(dir, "codex");
  const antigravity = join(dir, "antigravity");
  // The HOME of the CLI, so that no test opens a file of the real one.
  const home = join(dir, "user");
  mkdirSync(home);

  const defaults = {
    device: "testdev",
    postgres: { dsn: null },
    sources: {
      "claude-code": { enabled: true, root: ccRoot, billing: "free" },
      opencode: { enabled: false },
      junie: { enabled: true, root: junieRoot, billing: "free" },
      codex: { enabled: true, root: codexRoot, billing: "free" },
      antigravity: { enabled: true, root: antigravity, billing: "free" },
    },
    // catalogDb null: the CLI must not read the real OpenCode database (plan 025).
    pricing: { modelsJson: FIXTURE_MODELS, catalogDb: null, overrides: null },
    scenarios: [],
    // The recording of reads is behind a flag with no built-in value (unit 0015); the tests of reads need it on.
    features: { reads: true, units: false },
  };

  function writeConfig(obj = {}) {
    const merged = deepMerge(structuredClone(defaults), obj);
    writeFileSync(configPath, JSON.stringify(merged, null, 2));
    return merged;
  }
  writeConfig(); // a usable config exists even if a test never calls it

  function writeOverrides(overrides) {
    const p = join(dir, "overrides.json");
    writeFileSync(p, JSON.stringify({ overrides }, null, 2));
    return p;
  }

  function writeTranscript(lines) {
    const p = join(ccRoot, "proj", "sess1.jsonl");
    writeFileSync(p, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
    return p;
  }

  const environment = () => ({
    ...process.env,
    HOME: home,
    HARNESS_USAGE_CONFIG: configPath,
    HARNESS_USAGE_DATA_DIR: dataDir,
  });

  function run(...argv) {
    const res = spawnSync(process.execPath, ["--no-warnings", CLI, ...argv], {
      env: { ...environment(), NODE_NO_WARNINGS: "1" },
      encoding: "utf8",
    });
    return { code: res.status, stdout: res.stdout || "", stderr: res.stderr || "" };
  }

  // As `run`, but without blocking, for a server in this process to answer. Warnings stay on, so that a deprecation
  // of a dependency shows on standard error.
  function runAsync(...argv) {
    const env = environment();
    delete env.NODE_NO_WARNINGS;
    const child = spawn(process.execPath, [CLI, ...argv], { env });
    const output = { stdout: "", stderr: "" };
    for (const stream of ["stdout", "stderr"]) {
      child[stream].setEncoding("utf8").on("data", (chunk) => { output[stream] += chunk; });
    }
    return new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => resolve({ code, ...output }));
    });
  }

  function cleanup() {
    rmSync(dir, { recursive: true, force: true });
  }

  return {
    dir,
    home,
    dataDir,
    configPath,
    ccRoot,
    junieRoot,
    codexRoot,
    antigravityRoot: antigravity,
    writeConfig,
    writeOverrides,
    writeTranscript,
    run,
    runAsync,
    cleanup,
  };
}

/**
 * Takes one login on `socket`: asks for the password in clear text, hands it to `record` and refuses the login. The
 * client must not ask for TLS.
 */
function refuseLogin(socket, record) {
  const askForPassword = Buffer.from([0x52, 0, 0, 0, 8, 0, 0, 0, 3]);
  const fields = Buffer.from("SFATAL\0C28P01\0Mpassword authentication failed\0\0");
  const refusal = Buffer.concat([Buffer.from("E"), Buffer.alloc(4), fields]);
  refusal.writeInt32BE(fields.length + 4, 1);
  let received = Buffer.alloc(0);
  let asked = false;

  // The startup message has no type byte: its length comes first.
  function takeStartup() {
    if (received.length < 4 || received.length < received.readInt32BE(0)) return;
    received = received.subarray(received.readInt32BE(0));
    asked = true;
    socket.write(askForPassword);
  }

  // `p`, the length, the password and a null byte.
  function takePassword() {
    if (received.length < 5 || received.length < 1 + received.readInt32BE(1)) return;
    record(received.toString("utf8", 5, received.readInt32BE(1)));
    socket.end(refusal);
  }

  socket.on("error", () => {});
  socket.on("data", (chunk) => {
    received = Buffer.concat([received, chunk]);
    if (asked) takePassword();
    else takeStartup();
  });
}

/** A server on 127.0.0.1 that speaks enough of the Postgres protocol to take a password, see `refuseLogin`. */
export async function fakePostgres() {
  const passwords = [];
  let connections = 0;
  const server = createServer((socket) => {
    connections += 1;
    refuseLogin(socket, (password) => passwords.push(password));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

  return {
    port: server.address().port,
    passwords,
    get connections() { return connections; },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** Parsed outbox event payloads, with pk + synced attached, ordered by ts. */
export function readOutbox(dataDir) {
  const db = new DatabaseSync(join(dataDir, "state.sqlite"), { readOnly: true });
  try {
    return db
      .prepare("SELECT pk, synced, payload FROM outbox ORDER BY ts")
      .all()
      .map((r) => ({ pk: r.pk, synced: r.synced, ...JSON.parse(r.payload) }));
  } finally {
    db.close();
  }
}

/** Parsed scenario payloads, with pk + scenario + synced attached. */
export function readScenarios(dataDir) {
  const db = new DatabaseSync(join(dataDir, "state.sqlite"), { readOnly: true });
  try {
    return db
      .prepare("SELECT pk, scenario, synced, payload FROM outbox_scenario")
      .all()
      .map((r) => ({
        pk: r.pk,
        scenario: r.scenario,
        synced: r.synced,
        ...JSON.parse(r.payload),
      }));
  } finally {
    db.close();
  }
}

/**
 * An OpenCode database at `path` with the tables of a given version (plan 025):
 *
 * - `v1` (default true): 1.19.6's `message` and `session`. 1.19.6 also has an
 *   EMPTY `session_message` whose foreign key is on `session`, and a
 *   `workspace` with a `branch` column. It has no `kv` table.
 * - `v2`: 2.4.2's `session_v2` and `session_message`, `workspace` without
 *   `branch`, and `kv`. With `v1` as well, this is a converted database.
 *
 * Rows: `sessions` / `messages` go to the 1.x tables, `sessionsV2` /
 * `messagesV2` to the 2.x ones, `workspaces` to `workspace`, `kv` is a
 * { key: value } map (a non-string value is JSON-encoded). `data` is JSON-
 * encoded unless it is already a string.
 */
export function openCodeDb(path, spec = {}) {
  const { v1 = true, v2 = false } = spec;
  const rollups = `tokens_input INTEGER DEFAULT 0, tokens_output INTEGER DEFAULT 0,
    tokens_reasoning INTEGER DEFAULT 0, tokens_cache_read INTEGER DEFAULT 0, tokens_cache_write INTEGER DEFAULT 0`;
  const db = new DatabaseSync(path);
  try {
    if (v1) {
      db.exec(`
        CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, time_created INTEGER NOT NULL,
          time_updated INTEGER NOT NULL, data TEXT NOT NULL);
        CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, parent_id TEXT, workspace_id TEXT, ${rollups});
        CREATE TABLE part (id TEXT PRIMARY KEY, message_id TEXT NOT NULL, session_id TEXT NOT NULL,
          time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
      `);
    }
    if (v2) {
      db.exec(`
        CREATE TABLE session_v2 (id TEXT PRIMARY KEY, directory TEXT, parent_id TEXT, workspace_id TEXT, model TEXT,
          time_created INTEGER NOT NULL, ${rollups});
        CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL, type TEXT NOT NULL,
          seq INTEGER NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL, data TEXT NOT NULL);
        CREATE TABLE session_part (message_id TEXT NOT NULL, session_id TEXT NOT NULL, ordinal INTEGER NOT NULL,
          type TEXT NOT NULL, call_id TEXT, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL,
          data TEXT NOT NULL);
        CREATE TABLE workspace (id TEXT PRIMARY KEY, provider TEXT, binding TEXT, created_at INTEGER,
          last_used_at INTEGER);
        CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, time_created INTEGER NOT NULL,
          time_updated INTEGER NOT NULL);
      `);
    } else {
      db.exec(`
        CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES session(id),
          type TEXT NOT NULL, seq INTEGER NOT NULL, time_created INTEGER NOT NULL, time_updated INTEGER NOT NULL,
          data TEXT NOT NULL);
        CREATE TABLE workspace (id TEXT PRIMARY KEY, branch TEXT, directory TEXT);
      `);
    }
    const json = (v) => (typeof v === "string" ? v : JSON.stringify(v));
    const insertSession = (tbl, s) =>
      db
        .prepare(
          `INSERT INTO ${tbl} (id, directory, parent_id, workspace_id, tokens_input, tokens_output,
             tokens_reasoning, tokens_cache_read, tokens_cache_write) VALUES (?,?,?,?,?,?,?,?,?)`,
        )
        .run(s.id, s.directory ?? null, s.parent_id ?? null, s.workspace_id ?? null, s.tokens_input ?? 0,
          s.tokens_output ?? 0, s.tokens_reasoning ?? 0, s.tokens_cache_read ?? 0, s.tokens_cache_write ?? 0);
    // 2.x also has the session's current model and its creation time. A value is stored as given, so that a test
    // can put a malformed one there: `model` is JSON-encoded unless it is a string, and NULL by default.
    const insertSessionV2 = (s) =>
      db
        .prepare(
          `INSERT INTO session_v2 (id, directory, parent_id, workspace_id, model, time_created, tokens_input,
             tokens_output, tokens_reasoning, tokens_cache_read, tokens_cache_write) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(s.id, s.directory ?? null, s.parent_id ?? null, s.workspace_id ?? null,
          s.model === undefined || s.model === null ? null : json(s.model), s.time_created ?? 1795000000000,
          s.tokens_input ?? 0, s.tokens_output ?? 0, s.tokens_reasoning ?? 0, s.tokens_cache_read ?? 0,
          s.tokens_cache_write ?? 0);
    for (const s of spec.sessions || []) insertSession("session", s);
    for (const s of spec.sessionsV2 || []) insertSessionV2(s);
    for (const w of spec.workspaces || []) {
      db.prepare("INSERT INTO workspace (id, branch) VALUES (?, ?)").run(w.id, w.branch ?? null);
    }
    for (const m of spec.messages || []) {
      db.prepare("INSERT INTO message VALUES (?,?,?,?,?)").run(
        m.id, m.session_id, m.time_created ?? 0, m.time_updated ?? 0, json(m.data));
    }
    let seq = 0;
    for (const m of spec.messagesV2 || []) {
      db.prepare("INSERT INTO session_message VALUES (?,?,?,?,?,?,?)").run(
        m.id, m.session_id, m.type ?? "assistant", seq++, m.time_created ?? 0, m.time_updated ?? 0, json(m.data));
    }
    for (const part of spec.parts || []) {
      db.prepare("INSERT INTO part VALUES (?,?,?,?,?,?)").run(
        part.id, part.message_id ?? "m", part.session_id, part.time_created ?? 0, part.time_updated ?? 0,
        json(part.data));
    }
    let ordinal = 0;
    for (const part of spec.partsV2 || []) {
      db.prepare("INSERT INTO session_part VALUES (?,?,?,?,?,?,?,?)").run(
        part.message_id ?? "m", part.session_id, ordinal++, "tool", part.call_id, part.time_created ?? 0,
        part.time_updated ?? 0, json(part.data));
    }
    for (const [key, value] of Object.entries(spec.kv || {})) {
      db.prepare("INSERT INTO kv VALUES (?,?,?,?)").run(key, json(value), 0, spec.kvTimeUpdated ?? 0);
    }
  } finally {
    db.close();
  }
  return path;
}

/** The assistant `data` of a 1.x message; override anything. */
export const ocData1 = (over = {}) => ({
  role: "assistant",
  providerID: "openai",
  modelID: "gpt-6.2-sol",
  agent: "build",
  time: { created: 1795000000000, completed: 1795000003000 },
  tokens: { total: 1165, input: 100, output: 10, reasoning: 5, cache: { read: 1000, write: 50 } },
  ...over,
});

/** The same message as 2.4.2 stores it: model nested, no role, no tokens.total. */
export const ocData2 = (over = {}) => ({
  agent: "build",
  model: { providerID: "openai", id: "gpt-6.2-sol", variant: "high" },
  finish: "stop",
  cost: 0,
  time: { created: 1795000000000, completed: 1795000003000 },
  tokens: { input: 100, output: 10, reasoning: 5, cache: { read: 1000, write: 50 } },
  ...over,
});

/**
 * One Junie session directory under `root`: events.jsonl from `events` (each an
 * object, or a string written as it is), summary.json when `summary` is given,
 * and an entry appended to <root>/index.jsonl when `index` is given. Returns the
 * path of events.jsonl.
 */
export function junieSession(root, { id, events = [], summary, index }) {
  const dir = join(root, id);
  mkdirSync(dir, { recursive: true });
  const eventsPath = join(dir, "events.jsonl");
  const asText = (line) => (typeof line === "string" ? line : JSON.stringify(line));
  writeFileSync(eventsPath, events.map((line) => `${asText(line)}\n`).join(""));
  if (summary) writeFileSync(join(dir, "summary.json"), JSON.stringify(summary));
  if (index) appendFileSync(join(root, "index.jsonl"), JSON.stringify({ sessionId: id, ...index }) + "\n");
  return eventsPath;
}

export const JUNIE_MAIN = { kind: "MainAgent", id: "main", name: "main" };

/** A `modelUsage` entry of a Junie response, or of a summary's totals. */
export const junieUsage = (over = {}) => ({
  model: "gpt-6-luna",
  inputTokens: 100,
  cacheInputTokens: 1000,
  cacheCreateTokens: 20,
  outputTokens: 10,
  cost: 0.001,
  time: 0,
  ...over,
});

/** One LLM response as a line of Junie's events.jsonl. */
export const JUNIE_TIME = Date.parse("2026-12-03T16:15:00Z");

export function responseLine({ agent = JUNIE_MAIN, modelUsage, timestampMs = JUNIE_TIME } = {}) {
  const agentEvent = { kind: "LlmResponseMetadataEvent", agent, modelUsage: modelUsage ?? [junieUsage()] };
  const event = { state: "IN_PROGRESS", agentEvent };
  return { kind: "SessionA2uxEvent", event, taskId: "task-261203-171500-abcd", timestampMs };
}

export const CODEX_SESSION = "01a250c8-0000-7000-8000-000000000001";
export const CODEX_TIME = "2026-12-07T13:54:09.448Z";

/**
 * A rollout file <root>/<YYYY>/<MM>/<DD>/<name> from `lines` (each an object, or
 * a string written as it is). Returns its path.
 */
export function codexRollout(root, { date = "2026-12-07", name = "rollout-2026-12-07T13-53-49-a.jsonl", lines = [] }) {
  const dir = join(root, ...date.split("-"));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  const asText = (line) => (typeof line === "string" ? line : JSON.stringify(line));
  writeFileSync(path, lines.map((line) => `${asText(line)}\n`).join(""));
  return path;
}

const codexLine = (type, payload, timestamp = CODEX_TIME) => ({ timestamp, ordinal: 0, type, payload });

/** The `session_meta` line of a rollout; `over` overrides its payload. */
export const codexSessionMeta = (over = {}) =>
  codexLine("session_meta", {
    id: CODEX_SESSION,
    cwd: "/work",
    git: { branch: "main" },
    model_provider: "openai",
    source: "cli",
    ...over,
  });

export const codexTurnContext = (model = "gpt-6.1-sol") => codexLine("turn_context", { model, cwd: "/work" });

export const codexThreadSettings = (serviceTier) =>
  codexLine("event_msg", { type: "thread_settings_applied", thread_settings: { service_tier: serviceTier } });

/** The six counters of one response, as Codex reports them. */
export const codexUsage = (over = {}) => ({
  input_tokens: 1000,
  cached_input_tokens: 600,
  cache_write_input_tokens: 0,
  output_tokens: 300,
  reasoning_output_tokens: 120,
  total_tokens: 1300,
  ...over,
});

/** The usage of a response without any token. */
export const codexNoUsage = () => Object.fromEntries(Object.keys(codexUsage()).map((counter) => [counter, 0]));

/**
 * One `token_usage_record` line. `over` overrides its payload (a key set to
 * undefined is left out of the file), `timestamp` the line's time.
 */
export const codexUsageRecord = (over = {}, { timestamp } = {}) => {
  const usage = "usage" in over ? over.usage : codexUsage();
  const payload = {
    session_id: CODEX_SESSION,
    thread_id: CODEX_SESSION,
    turn_id: "turn-1",
    response_id: "resp_1",
    usage,
    turn_token_usage: usage,
    thread_token_usage: usage,
    ...over,
  };
  return codexLine("token_usage_record", payload, timestamp);
};

export const codexTokenCount = () =>
  codexLine("event_msg", {
    type: "token_count",
    info: { last_token_usage: codexUsage(), total_token_usage: codexUsage() },
  });

// --- protobuf, as far as the Antigravity source reads it ---------------------

function pbNumber(value) {
  const bytes = [];
  let rest = BigInt(value);
  do {
    const low = Number(rest & 0x7fn);
    rest >>= 7n;
    bytes.push(rest ? low | 0x80 : low);
  } while (rest);
  return Buffer.from(bytes);
}

const pbTag = (number, wireType) => pbNumber(number * 8 + wireType);

export const pbVarint = (number, value) => Buffer.concat([pbTag(number, 0), pbNumber(value)]);

export function pbBytes(number, bufferOrString) {
  const bytes = Buffer.from(bufferOrString);
  return Buffer.concat([pbTag(number, 2), pbNumber(bytes.length), bytes]);
}

export const pbMessage = (...fields) => Buffer.concat(fields);

export const pbFixed64 = (number) => Buffer.concat([pbTag(number, 1), Buffer.alloc(8, 0xff)]);

export const pbFixed32 = (number) => Buffer.concat([pbTag(number, 5), Buffer.alloc(4, 0xff)]);

// --- antigravity (feature 0003) ----------------------------------------------

// The field of each counter in `ModelUsageStats`.
const AGY_COUNTERS = {
  input_tokens: 2,
  output_tokens: 3,
  cache_write_tokens: 4,
  cache_read_tokens: 5,
  thinking_output_tokens: 9,
  response_output_tokens: 10,
};

/** The counters of one generation; one set to undefined is left out of the message. */
export const agyUsage = (over = {}) => ({
  input_tokens: 3511,
  output_tokens: 900,
  cache_read_tokens: 83321,
  thinking_output_tokens: 700,
  response_output_tokens: 200,
  ...over,
});

/** One `custom_metadata` entry of a model call; `value` is a string or a buffer. */
export const agyMetadata = (key, value) => pbBytes(20, pbMessage(pbBytes(1, key), pbBytes(2, value)));

/**
 * The `data` blob of a `gen_metadata` row. A part given as null is left out, and
 * `extra` holds more encoded fields of the model call.
 */
export function agyGeneration({
  usage = agyUsage(), model = "gemini-4-hydrogen", responseId = "resp-1", lastStepIndex = 0, extra = [],
} = {}) {
  const optional = (value, encode) => (value === null ? [] : [encode(value)]);
  const stats = (counters) => {
    const counts = Object.entries(AGY_COUNTERS)
      .filter(([name]) => counters[name] !== undefined)
      .map(([name, number]) => pbVarint(number, counters[name]));
    const ids = optional(responseId, (id) => pbMessage(pbBytes(7, id), pbBytes(11, id)));
    return pbBytes(4, pbMessage(pbVarint(1, 1234), ...counts, ...ids));
  };
  const stepEntry = (index) => agyMetadata("last_step_index", String(index));
  const call = pbMessage(
    ...optional(usage, stats),
    ...optional(model, (name) => pbBytes(19, name)),
    ...optional(lastStepIndex, stepEntry),
    ...extra,
  );
  return pbBytes(1, call);
}

/** The `metadata` blob of a step created at `seconds` since the epoch. */
export const agyStep = (seconds) => pbBytes(1, pbMessage(pbVarint(1, seconds), pbVarint(2, 5000)));

function newDatabase(path, schema, fill) {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(path + suffix, { force: true });
  const db = new DatabaseSync(path);
  try {
    db.exec(schema);
    fill(db);
  } finally {
    db.close();
  }
}

function conversationDb(path, { steps = [], generations = [] }) {
  const schema = `CREATE TABLE gen_metadata (idx INTEGER, data BLOB, size INTEGER);
    CREATE TABLE steps (idx INTEGER, metadata BLOB);`;
  newDatabase(path, schema, (db) => {
    const step = db.prepare("INSERT INTO steps VALUES (?, ?)");
    for (const { idx, seconds, metadata } of steps) step.run(idx, metadata === undefined ? agyStep(seconds) : metadata);
    const generation = db.prepare("INSERT INTO gen_metadata VALUES (?, ?, ?)");
    generations.forEach((entry, position) => {
      const row = Buffer.isBuffer(entry) ? { data: entry } : entry;
      generation.run(row.idx ?? position, row.data, row.data.length);
    });
  });
}

function summariesDb(path, summaries) {
  const schema = `CREATE TABLE conversation_summaries (conversation_id TEXT, title TEXT, step_count INTEGER,
    last_modified_time DATETIME, workspace_uris TEXT);`;
  newDatabase(path, schema, (db) => {
    const insert = db.prepare("INSERT INTO conversation_summaries VALUES (?, 'a title', 1, ?, ?)");
    for (const { id, lastModified = "2026-12-07 10:00:00+00:00", workspaceUris = ["file:///work"] } of summaries) {
      insert.run(id, lastModified, JSON.stringify(workspaceUris));
    }
  });
}

/**
 * An `antigravity-cli` directory: a database per conversation `{ id, steps: [{
 * idx, seconds | metadata }], generations: [blob | { idx, data }] }`, and
 * conversation_summaries.db when `summaries` (`[{ id, lastModified,
 * workspaceUris }]`) is given. A database already there is written anew.
 * Returns `root`.
 */
export function antigravityRoot(root, { conversations = [], summaries } = {}) {
  mkdirSync(join(root, "conversations"), { recursive: true });
  for (const conversation of conversations) {
    conversationDb(join(root, "conversations", `${conversation.id}.db`), conversation);
  }
  if (summaries) summariesDb(join(root, "conversation_summaries.db"), summaries);
  return root;
}

function deepMerge(base, over) {
  for (const [k, v] of Object.entries(over || {})) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      base[k] = deepMerge(base[k] && typeof base[k] === "object" ? base[k] : {}, v);
    } else {
      base[k] = v;
    }
  }
  return base;
}

// --- the read tool, as far as the reads of feature 0012 are concerned ---------

/** An assistant record of Claude Code with one call of its Read tool. */
export const ccReadCall = (id, input = { file_path: "/p/a.md" }, over = {}) => ({
  type: "assistant",
  uuid: `call-${id}`,
  requestId: `req-${id}`,
  sessionId: "sess1",
  timestamp: "2026-09-01T10:00:00Z",
  cwd: "/p",
  message: {
    model: "claude-sonnet-5",
    content: [{ type: "tool_use", id, name: "Read", input }],
    usage: { input_tokens: 10, output_tokens: 1 },
  },
  ...over,
});

/** The user record answering a call, with the `toolUseResult` Claude Code writes for a text file. */
export const ccReadResult = (id, file = {}, over = {}) => {
  const content = file.content ?? "line one\nline two\n";
  return {
    type: "user",
    uuid: `result-${id}`,
    sessionId: "sess1",
    timestamp: "2026-09-01T10:00:05Z",
    cwd: "/p",
    message: { role: "user", content: [{ tool_use_id: id, type: "tool_result", content }] },
    toolUseResult: {
      type: "text",
      file: { filePath: "/p/a.md", content, numLines: 2, startLine: 1, totalLines: 2, ...file },
    },
    ...over,
  };
};

/** The part of OpenCode 1.x that holds a call of its read tool. */
export const oc1ReadPart = (callID, over = {}, state = {}) => ({
  type: "tool",
  tool: "read",
  callID,
  state: {
    status: "completed",
    input: { filePath: "/p/a.md" },
    output: "<path>/p/a.md</path>\n<type>file</type>\n<content>\n1: hello\n</content>",
    metadata: { truncated: false },
    time: { start: 1795000000000, end: 1795000001000 },
    ...state,
  },
  ...over,
});

/** The part of OpenCode 2.x that holds a call of its read tool. */
export const oc2ReadPart = (callId, over = {}, state = {}) => ({
  type: "tool",
  id: callId,
  name: "read",
  time: { created: 1795000000000, ran: 1795000000500, completed: 1795000001000 },
  state: {
    status: "completed",
    input: { path: "a.md" },
    content: [{ type: "text", text: "Read file a.md, lines 1-1\n1: hello" }],
    metadata: { truncated: false },
    ...state,
  },
  ...over,
});

// --- the session trace and what is divided by it (unit 0022) ------------------

export const TRACE_PATH = [".local", "state", "agentrite", ".session-trace", "trace.jsonl"];

/** A line of the session trace as AgentRite writes it; override anything. */
export const traceLine = (over = {}) => ({
  version: 1,
  time: "2026-12-02T10:00:00Z",
  project: "/p",
  unit: "0001-export",
  variant: null,
  role: "implementer",
  author: "Claude Code, anthropic/claude-sonnet-5-5",
  harness: "claude",
  session: "sess1",
  ...over,
});

/** The trace of `home` with these lines, an object or a string written as it is. Returns its path. */
export function writeTrace(home, lines) {
  const path = join(home, ...TRACE_PATH);
  mkdirSync(dirname(path), { recursive: true });
  const asText = (line) => (typeof line === "string" ? line : JSON.stringify(line));
  writeFileSync(path, lines.map((line) => `${asText(line)}\n`).join(""));
  return path;
}

/** An assistant record of Claude Code with usage and no tool call. */
export const ccTurn = (id, over = {}) => ({
  type: "assistant",
  uuid: id,
  requestId: id,
  sessionId: "sess1",
  timestamp: "2026-12-02T09:00:00Z",
  cwd: "/p",
  message: { model: "claude-sonnet-5", content: [], usage: { input_tokens: 100, output_tokens: 10 } },
  ...over,
});

/** A Claude Code transcript of one session under `home`, the user's or an extra one. Returns its path. */
export function ccSession(home, records, name = "sess1") {
  const directory = join(home, ".claude", "projects", "proj");
  mkdirSync(directory, { recursive: true });
  const path = join(directory, `${name}.jsonl`);
  writeFileSync(path, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
  return path;
}

/**
 * A working area for a test that runs the agent in process: its own HOME, data directory and configuration, set in
 * the environment, so it is made before the agent is imported. The harness files of the user lie in `home`, laid out
 * as in any home, and `box` is a directory for an extra one, listed under `homes` with the project `container`.
 */
export function inProcessArea() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "harness-usage-units-")));
  const home = join(root, "user");
  const box = join(root, "box");
  const dataDir = join(root, "data");
  const configPath = join(root, "config.json");
  mkdirSync(home);
  mkdirSync(box);
  process.env.HOME = home;
  process.env.HARNESS_USAGE_CONFIG = configPath;
  process.env.HARNESS_USAGE_DATA_DIR = dataDir;

  function writeConfig(over = {}) {
    const at = (...parts) => ({ enabled: true, billing: "free", root: join(home, ...parts) });
    const config = deepMerge({
      device: "testdev",
      postgres: { dsn: null },
      sources: {
        "claude-code": at(".claude", "projects"),
        opencode: { enabled: true, billing: "free", db: join(home, ".local", "share", "opencode", "opencode.db") },
        junie: at(".junie", "sessions"),
        codex: at(".codex", "sessions"),
        antigravity: at(".gemini", "antigravity-cli"),
      },
      homes: [{ home: box, project: "container" }],
      pricing: { modelsJson: FIXTURE_MODELS, catalogDb: null, overrides: null },
      scenarios: [],
      features: { reads: true, units: true },
    }, structuredClone(over));
    writeFileSync(configPath, JSON.stringify(config));
  }

  const rows = (sql) => {
    const db = new DatabaseSync(join(dataDir, "state.sqlite"), { readOnly: true });
    try {
      return db.prepare(sql).all();
    } finally {
      db.close();
    }
  };
  const payloads = (table) =>
    rows(`SELECT payload FROM ${table} ORDER BY ts, pk`).map((row) => JSON.parse(row.payload));
  const archived = (name) => {
    try {
      return readdirSync(join(dataDir, name)).sort().flatMap((file) =>
        readFileSync(join(dataDir, name, file), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)));
    } catch (error) {
      if (error.code === "ENOENT") return [];
      throw error;
    }
  };

  writeConfig();
  return {
    root,
    home,
    box,
    dataDir,
    configPath,
    writeConfig,
    rows,
    events: () => payloads("outbox"),
    labels: () => payloads("outbox_label"),
    archived,
    /** Removes everything stored and every file of both homes. */
    wipe() {
      for (const directory of [dataDir, home, box]) rmSync(directory, { recursive: true, force: true });
      mkdirSync(home);
      mkdirSync(box);
      writeConfig();
    },
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  };
}

const VIEW = (name) => new RegExp(`CREATE OR REPLACE VIEW ${name} AS\\n[\\s\\S]*?;\\n`);
export const SCHEMA_SQL = join(HERE, "..", "..", "server", "postgres", "init", "01-schema.sql");

/**
 * The two views that divide usage among labels, taken from the schema and run in an in-memory SQLite database over
 * plain tables of the three kinds of rows. `columns` names each table's columns. SQLite has neither `regexp_replace`
 * nor `jsonb_build_array`, so both are functions here.
 */
export function attributionDatabase({ columns, events = [], labels = [], scenarios = [] }) {
  const db = withPostgresFunctions(new DatabaseSync(":memory:"));
  const tables = { usage_event: events, usage_label: labels, usage_scenario: scenarios };
  for (const [table, list] of Object.entries(tables)) {
    const names = columns[table];
    db.exec(`CREATE TABLE ${table} (${names.join(", ")})`);
    const insert = db.prepare(`INSERT INTO ${table} VALUES (${names.map(() => "?").join(", ")})`);
    const value = (held) => (typeof held === "boolean" ? Number(held) : (held ?? null));
    for (const row of list) insert.run(...names.map((name) => value(row[name])));
  }
  return withViews(db);
}

// What the views and the sink's statements call, and SQLite has not.
function withPostgresFunctions(db) {
  db.function("regexp_replace", (value, pattern, replacement) => value.replace(new RegExp(pattern), replacement));
  db.function("jsonb_build_array", { varargs: true }, (...values) =>
    `[${values.map((value) => JSON.stringify(value)).join(", ")}]`);
  db.function("now", () => new Date().toISOString());
  return db;
}

function withViews(db) {
  const schema = readFileSync(SCHEMA_SQL, "utf8");
  for (const name of ["usage_attributed", "usage_attributed_price"]) {
    const view = schema.match(VIEW(name))?.[0];
    if (!view) throw new Error(`01-schema.sql has no view ${name}`);
    db.exec(view.replace("OR REPLACE VIEW", "VIEW IF NOT EXISTS"));
  }
  return db;
}

/**
 * The tables the sink writes, each under its primary key, and the two views, in a SQLite database at `path`. The
 * columns are the sink's own, imported here so that a test sets HOME before the agent is loaded.
 */
export async function sinkDatabase(path) {
  const { FIELD_ORDER, READ_FIELD_ORDER, LABEL_FIELD_ORDER } = await import("../src/record.js");
  const { SCENARIO_COLUMNS } = await import("../src/sink-postgres.js");
  const event = ["harness", "session_id", "message_id"];
  const tables = {
    usage_event: [FIELD_ORDER, event],
    usage_scenario: [SCENARIO_COLUMNS, [...event, "scenario"]],
    usage_read: [READ_FIELD_ORDER, ["harness", "session_id", "call_id"]],
    usage_label: [["label_key", ...LABEL_FIELD_ORDER], ["label_key"]],
  };
  const db = withPostgresFunctions(new DatabaseSync(path));
  for (const [table, [columns, key]] of Object.entries(tables)) {
    db.exec(`CREATE TABLE IF NOT EXISTS ${table} (${columns.join(", ")}, synced_at, PRIMARY KEY (${key.join(", ")}))`);
  }
  return withViews(db);
}

// A value as SQLite holds what the sink passes to Postgres.
const sqliteValue = (value) => {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "boolean" ? Number(value) : (value ?? null);
};

/** The `query` of a `pg` pool over a SQLite database: the statement's `$1` placeholders become its `?`. */
export const sqliteQuery = (db) => async (sql, params = []) => {
  const ordered = [];
  const statement = sql.replace(/\$(\d+)/g, (_, number) => {
    ordered.push(sqliteValue(params[number - 1]));
    return "?";
  });
  return { rows: db.prepare(statement).all(...ordered) };
};
