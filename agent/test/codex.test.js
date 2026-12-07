// codex.test.js: the Codex source (feature 0002), on rollout files built in
// temporary directories.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync, chmodSync, mkdtempSync, mkdirSync, realpathSync, renameSync, rmSync, symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { extractCodex } from "../src/sources/codex.js";
import { projectRootOf } from "../src/project.js";
import {
  CODEX_SESSION, codexRollout, codexSessionMeta, codexThreadSettings, codexTokenCount, codexTurnContext,
  codexUsage, codexUsageRecord, readOutbox, scratch,
} from "./helpers.js";

const TMP = [];
// realpath: tmpdir() may itself be a symlink (macOS), and paths are compared.
const mkTmp = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "harness-usage-codex-")));
  TMP.push(dir);
  return dir;
};
after(() => {
  for (const dir of TMP) rmSync(dir, { recursive: true, force: true });
});

function memoryStore() {
  const cursors = new Map();
  const values = new Map();
  return {
    cursors,
    values,
    getFileCursor: (path) => cursors.get(path) ?? null,
    setFileCursor: (path, cursor) => cursors.set(path, cursor),
    getKV: (key) => values.get(key) ?? null,
    setKV: (key, value) => values.set(key, String(value)),
  };
}

const configFor = (root, over = {}) => ({ sources: { codex: { root } }, homes: [], ...over });

async function extract(config, store = memoryStore(), full = false) {
  const events = [];
  for await (const event of extractCodex({ store, config, full })) events.push(event);
  return events;
}

const header = () => [codexSessionMeta(), codexTurnContext()];
const record = (id, over = {}, options) => codexUsageRecord({ response_id: id, ...over }, options);
const ids = (events) => events.map((event) => event.message_id);
const asLines = (lines) => lines.map((line) => `${JSON.stringify(line)}\n`).join("");

function rootWith(lines) {
  const root = mkTmp();
  codexRollout(root, { lines });
  return root;
}

test("one event per token_usage_record, keyed by its ids, and none for token_count", async () => {
  const [first, second, third] = ["resp_1", "resp_2", "resp_3"].map((id) => record(id));
  const lines = [...header(), first, codexTokenCount(), second, codexTokenCount(), third];
  const events = await extract(configFor(rootWith(lines)));
  assert.deepEqual(
    events.map((event) => [event.harness, event.session_id, event.message_id]),
    ["resp_1", "resp_2", "resp_3"].map((id) => ["codex", CODEX_SESSION, id]),
  );
});

test("a record without a response_id gives no event, and the others are recorded", async () => {
  const lines = [...header(), record(undefined), record(""), record("resp_2")];
  assert.deepEqual(ids(await extract(configFor(rootWith(lines)))), ["resp_2"]);
});

const tokens = (event) => [
  event.input_tokens, event.cache_read_tokens, event.cache_write_5m_tokens, event.cache_write_1h_tokens,
  event.output_tokens, event.reasoning_tokens,
];

test("tokens map so that none is counted twice", async () => {
  const lines = [
    ...header(),
    record("mapped", { usage: codexUsage({ cache_write_input_tokens: 100 }) }),
    record("floored", {
      usage: codexUsage({ input_tokens: 500, cache_write_input_tokens: 100, output_tokens: 100 }),
    }),
    record("missing", { usage: { input_tokens: 7 } }),
    record("zero", {
      usage: {
        input_tokens: 0, cached_input_tokens: 0, cache_write_input_tokens: 0, output_tokens: 0,
        reasoning_output_tokens: 0, total_tokens: 0,
      },
    }),
  ];
  assert.deepEqual((await extract(configFor(rootWith(lines)))).map(tokens), [
    [300, 600, 100, 0, 180, 120],
    [0, 600, 100, 0, 0, 120],
    [7, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0],
  ]);
});

test("model is that of the last turn_context, with -fast on the priority tier", async () => {
  const lines = [
    codexSessionMeta(),
    codexTurnContext("gpt-6.1-sol"),
    record("first"),
    codexTurnContext("gpt-6.2-sol"),
    record("second"),
    codexThreadSettings("priority"),
    record("fast"),
    codexThreadSettings("default"),
    record("default"),
  ];
  const events = await extract(configFor(rootWith(lines)));
  const models = ["gpt-6.1-sol", "gpt-6.2-sol", "gpt-6.2-sol-fast", "gpt-6.2-sol"];
  assert.deepEqual(events.map((event) => event.model), models);
  assert.deepEqual(new Set(events.map((event) => event.provider)), new Set(["openai"]));
});

test("a record before any turn_context, or in a file without session_meta, is recorded without them", async () => {
  const [event] = await extract(configFor(rootWith([codexThreadSettings("priority"), record("bare")])));
  assert.deepEqual(
    [event.model, event.provider, event.project, event.git_branch, event.agent],
    [null, null, null, null, null],
  );
});

test("ts is the record line's timestamp, and a second full read gives identical events", async () => {
  const later = "2026-12-07T22:54:09.001Z";
  const root = rootWith([...header(), record("a"), record("b", {}, { timestamp: later })]);
  const store = memoryStore();
  const first = await extract(configFor(root), store);
  assert.deepEqual(first.map((event) => event.ts), ["2026-12-07T13:54:09.448Z", later]);
  assert.deepEqual(await extract(configFor(root), store, true), first);
});

test("project is the repository root of the session's cwd, git_branch its branch", async () => {
  const repo = mkTmp();
  mkdirSync(join(repo, ".git"));
  mkdirSync(join(repo, "sub"));
  const cwd = join(repo, "sub");
  const root = rootWith([codexSessionMeta({ cwd, git: { branch: "topic" } }), codexTurnContext(), record("a")]);
  projectRootOf.cache.clear();
  const [event] = await extract(configFor(root));
  assert.deepEqual([event.project, event.git_branch], [repo, "topic"]);
  const [raw] = await extract(configFor(root, { project: { detectRoot: false } }));
  assert.equal(raw.project, cwd);
  const [branchless] = await extract(configFor(rootWith([codexSessionMeta({ git: undefined }), record("a")])));
  assert.equal(branchless.git_branch, null);
});

test("agent is the session's source", async () => {
  for (const source of ["cli", "exec", "vscode"]) {
    const [event] = await extract(configFor(rootWith([codexSessionMeta({ source }), record("a")])));
    assert.deepEqual([event.agent, event.is_sidechain], [source, false]);
  }
});

test("a subagent's file is described by its first session_meta, and its agent is its role", async () => {
  const subagent = { subagent: { thread_spawn: { parent_thread_id: CODEX_SESSION, agent_role: "reviewer" } } };
  const lines = [
    codexSessionMeta({ id: "child", source: subagent, cwd: "/child", git: { branch: "child-branch" } }),
    codexSessionMeta({ source: "cli", model_provider: "other", cwd: "/parent", git: { branch: "parent" } }),
    codexTurnContext(),
    record("sub", { thread_id: "child" }),
    record("main"),
  ];
  const events = await extract(configFor(rootWith(lines)));
  assert.deepEqual(
    events.map((event) => [event.agent, event.provider, event.project, event.git_branch, event.is_sidechain]),
    [
      ["reviewer", "openai", "/child", "child-branch", true],
      ["reviewer", "openai", "/child", "child-branch", false],
    ],
  );
});

// --- incremental reading ---------------------------------------------------

const described = (event) => [event.message_id, event.model, event.provider, event.project, event.agent];

test("a later run yields only what was appended, with the fields of earlier lines", async () => {
  const root = mkTmp();
  const path = codexRollout(root, { lines: [...header(), codexThreadSettings("priority"), record("a")] });
  const store = memoryStore();
  assert.deepEqual(ids(await extract(configFor(root), store)), ["a"]);
  appendFileSync(path, asLines([record("b")]));
  assert.deepEqual((await extract(configFor(root), store)).map(described), [
    ["b", "gpt-6.1-sol-fast", "openai", "/work", "cli"],
  ]);
  assert.deepEqual(await extract(configFor(root), store), []);
});

test("an unterminated last line is yielded on the run after it is completed", async () => {
  const root = mkTmp();
  const path = codexRollout(root, { lines: [...header(), record("a")] });
  const store = memoryStore();
  await extract(configFor(root), store);
  appendFileSync(path, JSON.stringify(record("b"))); // whole JSON, but no newline yet
  assert.deepEqual(await extract(configFor(root), store), []);
  appendFileSync(path, "\n");
  assert.deepEqual((await extract(configFor(root), store)).map(described), [
    ["b", "gpt-6.1-sol", "openai", "/work", "cli"],
  ]);
});

test("a file reached through a symlinked day directory too is read once, under the direct path", async () => {
  const root = mkTmp();
  const path = codexRollout(root, { lines: [...header(), record("a")] });
  const month = dirname(dirname(path));
  // Names on both sides of the real one, so that readdir order cannot decide.
  symlinkSync(dirname(path), join(month, "00"));
  symlinkSync(dirname(path), join(month, "99"));
  const store = memoryStore();
  assert.deepEqual(ids(await extract(configFor(root), store)), ["a"]);
  assert.deepEqual([...store.cursors.keys()], [path]);
});

test("a file reached only through a symlink keeps its resume point when another takes its place", async () => {
  const dir = mkTmp();
  const path = codexRollout(join(dir, "elsewhere"), { lines: [...header(), record("a")] });
  const root = join(dir, "sessions");
  const month = join(root, "2026", "12");
  mkdirSync(month, { recursive: true });
  symlinkSync(dirname(path), join(month, "07"));
  const store = memoryStore();
  assert.deepEqual(ids(await extract(configFor(root), store)), ["a"]);
  renameSync(join(month, "07"), join(month, "08"));
  appendFileSync(path, asLines([record("b")]));
  assert.deepEqual(ids(await extract(configFor(root), store)), ["b"]);
  assert.deepEqual([...store.cursors.keys()], [path]);
});

test("a file in two inputs is read once, by the device", async () => {
  const home = mkTmp();
  const own = join(home, "kept-elsewhere");
  const path = codexRollout(own, { lines: [...header(), record("a")] });
  mkdirSync(join(home, ".codex", "sessions", "2026", "12"), { recursive: true });
  symlinkSync(dirname(path), join(home, ".codex", "sessions", "2026", "12", "07"));
  const store = memoryStore();
  const events = await extract(configFor(own, { homes: [{ home, project: "sandbox" }] }), store);
  assert.deepEqual(events.map((event) => event.project), ["/work"]);
  assert.deepEqual([...store.cursors.keys()], [path]);
});

test("the first run reads every rollout on disk, and nothing else", async () => {
  const root = rootWith([...header(), record("a")]);
  codexRollout(root, { date: "2025-01-02", lines: [...header(), record("old")] });
  codexRollout(root, { name: "notes.jsonl", lines: [...header(), record("not-a-rollout")] });
  assert.deepEqual(ids(await extract(configFor(root))).sort(), ["a", "old"]);
  assert.deepEqual(await extract(configFor(join(root, "missing"))), []);
});

test("without a stored context that matches the cursor, the file is read from its start", async () => {
  const root = mkTmp();
  const path = codexRollout(root, { lines: [...header(), record("a")] });
  const store = memoryStore();
  await extract(configFor(root), store);
  appendFileSync(path, asLines([record("b")]));
  const whole = await extract(configFor(root));
  const [key] = store.values.keys();
  assert.equal(key, `watermark:codex:${path}`);
  const stored = JSON.parse(store.values.get(key));
  const cursor = store.cursors.get(path);

  for (const stale of [null, "not json", JSON.stringify({ ...stored, offset: stored.offset - 1 })]) {
    store.cursors.set(path, cursor);
    if (stale === null) store.values.delete(key);
    else store.values.set(key, stale);
    assert.deepEqual(await extract(configFor(root), store), whole, String(stale));
  }
});

test("a file replaced by another takes nothing from the old one", async () => {
  const root = mkTmp();
  const path = codexRollout(root, { lines: [...header(), record("a")] });
  const store = memoryStore();
  await extract(configFor(root), store);
  // Written beside the old file and moved over it, so that the inode differs.
  const other = codexRollout(root, { date: "2000-01-01", lines: [record("new"), record("newer"), record("newest")] });
  renameSync(other, path);
  const events = await extract(configFor(root), store);
  assert.deepEqual(events.map(described), [
    ["new", null, null, null, null],
    ["newer", null, null, null, null],
    ["newest", null, null, null, null],
  ]);
});

test("a full read rebuilds the context from the start", async () => {
  const root = mkTmp();
  const path = codexRollout(root, { lines: [...header(), record("a")] });
  const store = memoryStore();
  await extract(configFor(root), store);
  store.values.set(
    `watermark:codex:${path}`,
    JSON.stringify({ ...store.cursors.get(path), context: { provider: "stale", model: "stale" } }),
  );
  await extract(configFor(root), store, true);
  appendFileSync(path, asLines([record("b")]));
  assert.deepEqual((await extract(configFor(root), store)).map(described), [
    ["b", "gpt-6.1-sol", "openai", "/work", "cli"],
  ]);
});

// --- input without the expected shape --------------------------------------

test("a line or a record without the expected shape gives no event and no error", async () => {
  const lines = [
    "not json",
    "null",
    "[]",
    { type: "session_meta" },
    { type: "turn_context", payload: null },
    { type: "event_msg" },
    { type: "token_usage_record", timestamp: "2026-12-07T13:54:09.448Z" },
    record("no-session", { session_id: undefined }),
    record("bad-time", {}, { timestamp: "yesterday" }),
    { ...record("no-time"), timestamp: undefined },
    record("text-counter", { usage: codexUsage({ input_tokens: "5" }) }),
    record("negative", { usage: codexUsage({ output_tokens: -1 }) }),
    record("fraction", { usage: codexUsage({ output_tokens: 1.5 }) }),
    record("null-counter", { usage: codexUsage({ cached_input_tokens: null }) }),
    record("no-usage", { usage: undefined }),
    record("list-usage", { usage: [] }),
    record("good"),
  ];
  assert.deepEqual(ids(await extract(configFor(rootWith(lines)))), ["good"]);
});

// --- extra homes -----------------------------------------------------------

function homeWithSessions() {
  const home = mkTmp();
  const root = join(home, ".codex", "sessions");
  mkdirSync(root, { recursive: true });
  return { home, root };
}

const homesConfig = (...homes) => configFor(join(mkTmp(), "none"), { homes });

test("a home's rollouts are filed under the home's project", async () => {
  const { home, root } = homeWithSessions();
  codexRollout(root, { lines: [...header(), record("a")] });
  const events = await extract(homesConfig({ home, project: "sandbox" }));
  assert.deepEqual(events.map((event) => [event.message_id, event.project]), [["a", "sandbox"]]);
});

test("a home's rollout that is a symlink out of the home is not read", async () => {
  const target = codexRollout(mkTmp(), { lines: [...header(), record("a")] });
  const { home, root } = homeWithSessions();
  const link = codexRollout(root, { lines: [] });
  rmSync(link);
  symlinkSync(target, link);
  assert.deepEqual(await extract(homesConfig({ home })), []);
});

test("a home whose .codex links out of it gives nothing", async () => {
  const outside = homeWithSessions();
  codexRollout(outside.root, { lines: [...header(), record("a")] });
  const home = mkTmp();
  symlinkSync(join(outside.home, ".codex"), join(home, ".codex"));
  assert.deepEqual(await extract(homesConfig({ home })), []);
});

test("a home's event out of bounds is dropped, the rest of the file kept", async () => {
  const { home, root } = homeWithSessions();
  const lines = [
    ...header(),
    record("huge", { usage: codexUsage({ input_tokens: 2e12 }) }),
    record("x".repeat(500)),
    record("nul\u0000"),
    record("list-usage", { usage: [] }),
    record("good"),
  ];
  codexRollout(root, { lines });
  assert.deepEqual(ids(await extract(homesConfig({ home }))), ["good"]);
});

const asRoot = process.getuid?.() === 0; // root reads a file whatever its mode

test("a home's unreadable rollout is skipped and the other files are read", { skip: asRoot }, async (context) => {
  const { home, root } = homeWithSessions();
  const locked = codexRollout(root, { lines: [...header(), record("locked")] });
  codexRollout(root, { name: "rollout-other.jsonl", lines: [...header(), record("ok")] });
  chmodSync(locked, 0o000);
  context.after(() => chmodSync(locked, 0o600));
  const store = memoryStore();
  assert.deepEqual(ids(await extract(homesConfig({ home }), store)), ["ok"]);
  assert.equal(store.cursors.has(locked), false);
  assert.equal(store.values.has(`watermark:codex:${locked}`), false);
});

test("a home reached through a second entry is read once", async () => {
  const { home, root } = homeWithSessions();
  codexRollout(root, { lines: [...header(), record("a")] });
  const alias = join(mkTmp(), "alias");
  symlinkSync(home, alias);
  assert.equal((await extract(homesConfig({ home }, { home: alias }))).length, 1);
});

// --- configuration and the store, through the CLI --------------------------

test("enabled and billing of the source apply to the device and to the homes", (context) => {
  const workspace = scratch();
  context.after(() => workspace.cleanup());
  const home = join(workspace.dir, "home");
  codexRollout(workspace.codexRoot, { lines: [...header(), record("own")] });
  codexRollout(join(home, ".codex", "sessions"), { lines: [...header(), record("sandboxed")] });

  workspace.writeConfig({ homes: [{ home }], sources: { codex: { enabled: false } } });
  assert.equal(workspace.run("sync", "--no-ship").code, 0);
  assert.deepEqual(readOutbox(workspace.dataDir), []);

  workspace.writeConfig({ homes: [{ home }], sources: { codex: { billing: "api" } } });
  assert.equal(workspace.run("sync", "--no-ship").code, 0);
  assert.deepEqual(readOutbox(workspace.dataDir).map((event) => event.billing), ["api", "api"]);
});

test("the context survives between runs of the CLI, and a backfill reads from the start", (context) => {
  const workspace = scratch();
  context.after(() => workspace.cleanup());
  const path = codexRollout(workspace.codexRoot, { lines: [...header(), record("a")] });
  assert.equal(workspace.run("sync", "--no-ship").code, 0);
  appendFileSync(path, asLines([record("b")]));
  const stored = () => readOutbox(workspace.dataDir).map((event) => [event.message_id, event.model]).sort();
  const both = [["a", "gpt-6.1-sol"], ["b", "gpt-6.1-sol"]];

  const second = workspace.run("sync", "--no-ship");
  assert.equal(second.code, 0);
  assert.match(second.stdout, /codex=1 /);
  assert.deepEqual(stored(), both);

  const backfill = workspace.run("backfill", "--no-ship");
  assert.equal(backfill.code, 0);
  assert.match(backfill.stdout, /codex=2 /);
  assert.deepEqual(stored(), both);
});
