// antigravity.test.js: the Antigravity source (feature 0003), on databases built
// in temporary directories.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  copyFileSync, linkSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { extractAntigravity, readConversation } from "../src/sources/antigravity.js";
import { projectRootOf } from "../src/project.js";
import {
  agyGeneration, agyMetadata, agyStep, agyUsage, antigravityRoot, pbBytes, pbVarint, readOutbox, scratch,
} from "./helpers.js";
import { LocalStore } from "../src/local-store.js";

const TMP = [];
// realpath: tmpdir() may itself be a symlink (macOS), and paths are compared.
const mkTmp = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "harness-usage-antigravity-")));
  TMP.push(dir);
  return dir;
};
after(() => {
  for (const dir of TMP) rmSync(dir, { recursive: true, force: true });
});

function memoryStore() {
  const values = new Map();
  return {
    values,
    getKV: (key) => values.get(key) ?? null,
    setKV: (key, value) => values.set(key, String(value)),
  };
}

const configFor = (root, over = {}) => ({ sources: { antigravity: { root } }, homes: [], ...over });

async function extract(config, store = memoryStore(), full = false) {
  const events = [];
  for await (const event of extractAntigravity({ store, config, full })) events.push(event);
  return events;
}

const FIRST = Date.parse("2026-12-07T10:00:00Z") / 1000;
const iso = (seconds) => new Date(seconds * 1000).toISOString();
const STEPS = [{ idx: 0, seconds: FIRST }, { idx: 1, seconds: FIRST + 60 }, { idx: 2, seconds: FIRST + 120 }];
const generation = (responseId, over = {}) => agyGeneration({ responseId, ...over });
const conversation = (id, generations, over = {}) => ({ id, steps: STEPS, generations, ...over });
const rootWith = (conversations, summaries) => antigravityRoot(mkTmp(), { conversations, summaries });
const rootOf = (generations, over) => rootWith([conversation("conv-a", generations, over)]);
const ids = (events) => events.map((event) => event.message_id).sort();
const dbPath = (root, id) => join(root, "conversations", `${id}.db`);
const watermarkOf = (path) => {
  const { dev, ino } = statSync(path, { bigint: true });
  return `watermark:antigravity:${dev}:${ino}`;
};

test("one event per generation with usage, keyed by the conversation and the response_id", async () => {
  const root = rootOf([
    generation("resp-1"),
    generation("no-counters", { usage: {} }),
    generation("resp-2"),
    generation("no-stats", { usage: null }),
    pbVarint(2, 1),
    generation("resp-3"),
  ]);
  const events = await extract(configFor(root));
  assert.deepEqual(
    events.map((event) => [event.harness, event.session_id, event.message_id]),
    ["resp-1", "resp-2", "resp-3"].map((id) => ["antigravity", "conv-a", id]),
  );
});

test("a generation without a response_id gives no event, and the others are recorded", async () => {
  const root = rootOf([generation(null), generation(""), generation("resp-2")]);
  assert.deepEqual(ids(await extract(configFor(root))), ["resp-2"]);
});

const tokens = (event) => [
  event.input_tokens, event.cache_read_tokens, event.cache_write_5m_tokens, event.cache_write_1h_tokens,
  event.reasoning_tokens, event.output_tokens,
];

test("tokens map with the input as reported and the thinking taken out of the output", async () => {
  const zero = {
    input_tokens: 0, output_tokens: 0, cache_write_tokens: 0, cache_read_tokens: 0,
    thinking_output_tokens: 0, response_output_tokens: 0,
  };
  const root = rootOf([
    generation("mapped", { usage: agyUsage({ cache_write_tokens: 40 }) }),
    generation("floored", { usage: agyUsage({ output_tokens: 600 }) }),
    generation("absent", { usage: { input_tokens: 7 } }),
    generation("zero", { usage: zero }),
  ]);
  assert.deepEqual((await extract(configFor(root))).map(tokens), [
    [3511, 83321, 40, 0, 700, 200],
    [3511, 83321, 0, 0, 700, 0],
    [7, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0],
  ]);
});

test("model is the name in the row, and the provider its vendor", async () => {
  const root = rootOf([
    generation("google"),
    generation("anthropic", { model: "claude-opus-5-5" }),
    generation("other", { model: "mystery-1" }),
    generation("unnamed", { model: null }),
  ]);
  assert.deepEqual((await extract(configFor(root))).map((event) => [event.model, event.provider]), [
    ["gemini-4-hydrogen", "google"],
    ["claude-opus-5-5", "anthropic"],
    ["mystery-1", null],
    [null, null],
  ]);
});

test("ts is the time of the step last_step_index names, else of the first step", async () => {
  const textEntry = pbBytes(20, Buffer.concat([pbBytes(1, "last_step_index"), pbBytes(2, "two")]));
  const root = rootOf(
    [
      generation("named", { lastStepIndex: 2 }),
      generation("unnamed", { lastStepIndex: null }),
      generation("not-a-number", { lastStepIndex: null, extra: [textEntry] }),
      generation("no-such-step", { lastStepIndex: 9 }),
      generation("step-without-time", { lastStepIndex: 3 }),
    ],
    // Out of order, so that the first step is the lowest idx and not the first row.
    { steps: [STEPS[2], STEPS[0], STEPS[1], { idx: 3, metadata: pbVarint(2, 1) }] },
  );
  const store = memoryStore();
  const events = await extract(configFor(root), store);
  assert.deepEqual(events.map((event) => event.ts), [FIRST + 120, FIRST, FIRST, FIRST, FIRST].map(iso));
  assert.deepEqual(await extract(configFor(root), store, true), events);
});

test("a row gives no event in a conversation without a step time to give it", async () => {
  const root = rootWith([
    conversation("untimed-first", [generation("a", { lastStepIndex: null }), generation("b", { lastStepIndex: 1 })], {
      steps: [{ idx: 0, metadata: pbVarint(2, 1) }, STEPS[1]],
    }),
    conversation("no-steps", [generation("c")], { steps: [] }),
  ]);
  assert.deepEqual(ids(await extract(configFor(root))), ["b"]);
});

test("project is the repository root of the first file:// workspace, and nothing else is set", async () => {
  const repo = mkTmp();
  mkdirSync(join(repo, ".git"));
  const sub = join(repo, "my sub");
  mkdirSync(sub);
  const uri = `file://${repo}/my%20sub`;
  const root = rootWith(
    [
      conversation("conv-a", [generation("a")]),
      conversation("conv-b", [generation("b")]),
      conversation("conv-c", [generation("c")]),
    ],
    [
      { id: "conv-a", workspaceUris: ["vscode://elsewhere", uri, "file:///second"] },
      { id: "conv-b", workspaceUris: [] },
    ],
  );
  projectRootOf.cache.clear();
  const byId = new Map((await extract(configFor(root))).map((event) => [event.message_id, event]));
  assert.deepEqual(["a", "b", "c"].map((id) => byId.get(id).project), [repo, null, null]);
  const { git_branch, agent, is_sidechain } = byId.get("a");
  assert.deepEqual([git_branch, agent, is_sidechain], [null, null, false]);
  const raw = await extract(configFor(root, { project: { detectRoot: false } }));
  assert.equal(raw.find((event) => event.message_id === "a").project, sub);
});

test("a conversation is read while it is being written, and its files are left as they are", async () => {
  const root = rootOf([generation("a")]);
  const path = dbPath(root, "conv-a");
  const writer = new DatabaseSync(path);
  try {
    writer.exec("PRAGMA journal_mode = WAL");
    writer.prepare("INSERT INTO gen_metadata VALUES (1, ?, 0)").run(generation("b"));
    writer.exec("BEGIN IMMEDIATE");
    writer.prepare("INSERT INTO gen_metadata VALUES (2, ?, 0)").run(generation("c"));
    const content = () => [readFileSync(path), readFileSync(`${path}-wal`)];
    const before = content();
    assert.deepEqual(ids(await extract(configFor(root))), ["a", "b"]);
    assert.deepEqual(content(), before);
    writer.exec("COMMIT");
  } finally {
    writer.close();
  }
  assert.deepEqual(ids(await extract(configFor(root))), ["a", "b", "c"]);
});

test("a conversation is read again when its last_modified_time changes, and on a full run", async () => {
  const conversations = [conversation("conv-a", [generation("a")]), conversation("conv-b", [generation("b")])];
  const summaries = [{ id: "conv-a" }, { id: "conv-b" }];
  const root = rootWith(conversations, summaries);
  const store = memoryStore();
  assert.deepEqual(ids(await extract(configFor(root), store)), ["a", "b"]);
  assert.deepEqual(await extract(configFor(root), store), []);

  antigravityRoot(root, {
    conversations: [conversation("conv-a", [generation("a"), generation("a2")])],
    summaries: [{ id: "conv-a", lastModified: "2026-12-07 11:00:00+00:00" }, { id: "conv-b" }],
  });
  assert.deepEqual(ids(await extract(configFor(root), store)), ["a", "a2"]);
  assert.deepEqual(ids(await extract(configFor(root), store, true)), ["a", "a2", "b"]);
});

test("a time that is only in the write-ahead log of the summaries is read", async () => {
  const root = rootWith([conversation("conv-a", [generation("a")])], [{ id: "conv-a" }]);
  const store = memoryStore();
  const writer = new DatabaseSync(join(root, "conversation_summaries.db"));
  try {
    writer.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0");
    await extract(configFor(root), store);
    writer.exec("UPDATE conversation_summaries SET last_modified_time = '2026-12-08 09:00:00+00:00'");
    assert.deepEqual(ids(await extract(configFor(root), store)), ["a"]);
  } finally {
    writer.close();
  }
});

test("a conversation not in the summaries, or without them, is read on every run", async () => {
  for (const summaries of [[{ id: "another" }], undefined]) {
    const root = rootWith([conversation("conv-a", [generation("a")])], summaries);
    const store = memoryStore();
    assert.deepEqual(ids(await extract(configFor(root), store)), ["a"]);
    assert.deepEqual(ids(await extract(configFor(root), store)), ["a"]);
    assert.deepEqual([...store.values.keys()], []);
  }
});

test("a database reached through a symlink too is read once and has one watermark", async () => {
  const root = rootWith([conversation("conv-b", [generation("a")])], [{ id: "conv-b" }]);
  symlinkSync(dbPath(root, "conv-b"), dbPath(root, "conv-a"));
  const store = memoryStore();
  const events = await extract(configFor(root), store);
  assert.deepEqual(events.map((event) => event.session_id), ["conv-b"]);
  assert.deepEqual([...store.values.keys()], [watermarkOf(dbPath(root, "conv-b"))]);
});

test("hard links to a database share one watermark, whichever of them is left", async () => {
  const root = rootWith([conversation("conv-a", [generation("a")])], [{ id: "conv-a" }, { id: "conv-b" }]);
  linkSync(dbPath(root, "conv-a"), dbPath(root, "conv-b"));
  const store = memoryStore();
  const [event] = await extract(configFor(root), store);
  rmSync(dbPath(root, event.session_id));
  assert.deepEqual(await extract(configFor(root), store), []);
  assert.equal(store.values.size, 1);
});

test("a large or negative number in a field that is not read leaves the generation as it is", async () => {
  // credit_cost, a signed int32 of the model call: -1 takes all 64 bits.
  const negative = pbVarint(13, 2n ** 64n - 1n);
  const root = rootOf([generation("a", { extra: [negative] })], {
    steps: [{ idx: 0, metadata: Buffer.concat([agyStep(FIRST), pbVarint(9, 2n ** 64n - 1n)]) }],
  });
  assert.deepEqual((await extract(configFor(root))).map((event) => [event.message_id, event.ts]), [["a", iso(FIRST)]]);
  assert.equal(readConversation(dbPath(root, "conv-a"), { conversationId: "conv-a" }).modelCalls, 1);
});

test("a number above 64 bits, in a field that is not read too, makes a blob that does not decode", async () => {
  const root = rootOf([generation("above", { extra: [pbVarint(13, 2n ** 64n)] }), generation("a")]);
  assert.deepEqual(ids(await extract(configFor(root))), ["a"]);
});

test("a model name that does not decode gives no event, and counts as a row without one", async () => {
  const garbled = pbBytes(19, Buffer.from([0xff, 0xfe]));
  const root = rootOf([generation("garbled", { model: null, extra: [garbled] }), generation("a")]);
  assert.deepEqual(ids(await extract(configFor(root))), ["a"]);
  const { problems } = readConversation(dbPath(root, "conv-a"), { conversationId: "conv-a" });
  assert.deepEqual(problems, ["no model name"]);
});

test("a blob that does not decode gives no event and no error", async () => {
  const truncated = generation("truncated").subarray(0, 12);
  const grouped = Buffer.from([0x0b, 0x0c]);
  const root = rootOf([truncated, grouped, generation("a")]);
  assert.deepEqual(ids(await extract(configFor(root))), ["a"]);
});

const subagentEntries = ({ parent = "conv-parent", type = "research" }) => [
  ...(parent === null ? [] : [agyMetadata("parent_cascade_id", parent)]),
  ...(type === null ? [] : [agyMetadata("subagent_type", type)]),
];
const subagentGeneration = (responseId, entries = {}, over = {}) =>
  generation(responseId, { extra: subagentEntries(entries), ...over });
const attribution = (event) => [event.agent, event.role, event.is_sidechain];
const NOT_UTF8 = Buffer.from([0xff, 0xfe]);

test("a subagent's generation has its type as agent and role, under its own conversation", async () => {
  const root = rootWith([
    conversation("conv-parent", [generation("main")]),
    conversation("conv-sub", [subagentGeneration("sub")]),
  ]);
  const byId = new Map((await extract(configFor(root))).map((event) => [event.message_id, event]));
  const [main, sub] = [byId.get("main"), byId.get("sub")];
  assert.deepEqual(attribution(main), [null, null, false]);
  assert.deepEqual(attribution(sub), ["research", "research", true]);
  assert.deepEqual([sub.session_id, sub.run], ["conv-sub", "conv-sub"]);
  assert.deepEqual(tokens(sub), tokens(main));
});

test("a generation without a parent_cascade_id that is a text is no subagent's", async () => {
  const root = rootOf([
    subagentGeneration("missing", { parent: null }),
    subagentGeneration("empty", { parent: "" }),
    subagentGeneration("not-utf-8", { parent: NOT_UTF8 }),
  ]);
  const events = await extract(configFor(root));
  assert.deepEqual(events.map(attribution), Array(3).fill([null, null, false]));
});

test("a subagent_type that is missing or unfit leaves agent and role null and the event kept", async () => {
  const longest = "a".repeat(500);
  const generations = [
    subagentGeneration("missing", { type: null }),
    subagentGeneration("empty", { type: "" }),
    subagentGeneration("not-utf-8", { type: NOT_UTF8 }),
    subagentGeneration("too-long", { type: `${longest}a` }),
    subagentGeneration("nul", { type: "a\u0000b" }),
    subagentGeneration("longest", { type: longest }),
  ];
  const own = await extract(configFor(rootOf(generations)));
  const { home } = homeWith({ conversations: [conversation("conv-a", generations)] });
  for (const events of [own, await extract(fromHomes({ home }))]) {
    assert.deepEqual(events.map(attribution), [
      ...Array(5).fill([null, null, true]),
      [longest, longest, true],
    ]);
  }
});

const modelsOf = async (names) => {
  const root = rootOf(names.map((model, position) => generation(`resp-${position}`, { model })));
  return (await extract(configFor(root))).map((event) => [event.model, event.provider]);
};

test("the effort at the end of a model's name is removed, whichever the model", async () => {
  const efforts = ["none", "low", "medium", "high", "xhigh", "max"];
  assert.deepEqual(
    await modelsOf(efforts.map((effort) => `claude-sonnet-5-5-${effort}`)),
    Array(efforts.length).fill(["claude-sonnet-5-5", "anthropic"]),
  );
  assert.deepEqual(await modelsOf(["gemini-4-hydrogen-high"]), [["gemini-4-hydrogen", "google"]]);
});

test("a name without an effort as its last part stays as it is", async () => {
  assert.deepEqual(await modelsOf(["claude-opus-5-5", "gemini-4-hydrogen", "claude-low-5", "mystery-maximum"]), [
    ["claude-opus-5-5", "anthropic"],
    ["gemini-4-hydrogen", "google"],
    ["claude-low-5", "anthropic"],
    ["mystery-maximum", null],
  ]);
});

test("a Claude generation maps its tokens as a Gemini one does", async () => {
  const usage = agyUsage({ cache_write_tokens: 40 });
  const root = rootOf([
    generation("gemini", { usage }),
    generation("claude", { usage, model: "claude-sonnet-5-5-low" }),
  ]);
  const [gemini, claude] = await extract(configFor(root));
  assert.deepEqual(tokens(claude), tokens(gemini));
});

function homeWith(spec) {
  const home = mkTmp();
  const root = antigravityRoot(join(home, ".gemini", "antigravity-cli"), spec);
  return { home, root };
}

const fromHomes = (...homes) => configFor(join(mkTmp(), "none"), { homes });

test("a home's conversations are filed under its project", async () => {
  const { home } = homeWith({ conversations: [conversation("conv-a", [generation("a")])], summaries: [] });
  const events = await extract(fromHomes({ home, project: "sandbox" }));
  assert.deepEqual(events.map((event) => [event.message_id, event.project]), [["a", "sandbox"]]);
  assert.deepEqual(ids(await extract(fromHomes({ home }, { home: `${home}/.` }))), ["a"]);
});

test("a database that is not a file inside its home is not read, its -wal and a link's target included", async () => {
  const outside = rootOf([generation("outside")]);
  const target = dbPath(outside, "conv-a");
  const { home, root } = homeWith({
    conversations: [conversation("walled", [generation("walled")]), conversation("kept", [generation("kept")])],
  });
  symlinkSync(target, dbPath(root, "linked"));
  symlinkSync(target, `${dbPath(root, "walled")}-wal`);
  // A database inside the home, reached by a link, with a -wal that leads out.
  const hidden = join(home, "hidden.db");
  copyFileSync(target, hidden);
  symlinkSync(target, `${hidden}-wal`);
  symlinkSync(hidden, dbPath(root, "via-link"));
  assert.deepEqual(ids(await extract(fromHomes({ home }))), ["kept"]);
});

test("summaries that are not a file inside their home count as absent", async () => {
  const outside = rootWith([], [{ id: "conv-a" }]);
  const { home, root } = homeWith({ conversations: [conversation("conv-a", [generation("a")])] });
  symlinkSync(join(outside, "conversation_summaries.db"), join(root, "conversation_summaries.db"));
  const store = memoryStore();
  assert.deepEqual(ids(await extract(fromHomes({ home }), store)), ["a"]);
  assert.deepEqual([...store.values.keys()], []);
});

test("what a home holds wrongly is skipped and the rest kept", async () => {
  const { home, root } = homeWith({
    conversations: [
      conversation("conv-a", [
        { idx: "text", data: generation("text-idx") },
        { data: "not a blob" },
        generation("too-many", { usage: agyUsage({ input_tokens: 2e9 }) }),
        generation("a"),
      ]),
    ],
    summaries: [{ id: "conv-a" }, { id: "damaged" }],
  });
  writeFileSync(dbPath(root, "damaged"), "not a database, but long enough to be taken for one ".repeat(20));
  const store = memoryStore();
  assert.deepEqual(ids(await extract(fromHomes({ home }), store)), ["a"]);
  assert.deepEqual([...store.values.keys()], [watermarkOf(dbPath(root, "conv-a"))]);
});

test("a database whose tables are views is not read", async () => {
  const { home, root } = homeWith({ conversations: [conversation("conv-a", [generation("a")])] });
  const db = new DatabaseSync(dbPath(root, "conv-a"));
  db.exec("ALTER TABLE gen_metadata RENAME TO hidden; CREATE VIEW gen_metadata AS SELECT * FROM hidden");
  db.close();
  assert.deepEqual(await extract(fromHomes({ home })), []);
});

test("a damaged database of the device's own is skipped and the others are read", async () => {
  const root = rootOf([generation("a")]);
  writeFileSync(dbPath(root, "damaged"), "not a database, but long enough to be taken for one ".repeat(20));
  assert.deepEqual(ids(await extract(configFor(root))), ["a"]);
});

test("inputs are listed by their .db names, and a name that is only .db is not one", async () => {
  const root = rootOf([generation("a")]);
  renameSync(dbPath(root, "conv-a"), join(root, "conversations", ".db"));
  assert.deepEqual(await extract(configFor(root)), []);
  assert.deepEqual(await extract(configFor(join(root, "missing"))), []);
});

// --- through the CLI ---------------------------------------------------------

function cliScratch(context) {
  const work = scratch();
  context.after(work.cleanup);
  const sync = (...argv) => {
    const result = work.run(...(argv.length ? argv : ["sync"]), "--no-ship");
    assert.equal(result.code, 0, result.stderr);
    return result.stdout;
  };
  return { ...work, sync };
}

test("a disabled source reads nothing, and its billing applies to the extra homes", (context) => {
  const work = cliScratch(context);
  const { home } = homeWith({ conversations: [conversation("conv-h", [generation("home")])] });
  antigravityRoot(work.antigravityRoot, { conversations: [conversation("conv-a", [generation("own")])] });

  work.writeConfig({ homes: [{ home }], sources: { antigravity: { enabled: false } } });
  work.sync();
  assert.deepEqual(readOutbox(work.dataDir), []);

  work.writeConfig({ homes: [{ home }], sources: { antigravity: { billing: "api" } } });
  work.sync();
  assert.deepEqual(
    readOutbox(work.dataDir).map((event) => [event.message_id, event.billing]).sort(),
    [["home", "api"], ["own", "api"]],
  );
});

test("a conversation copied into two homes is stored once", (context) => {
  const work = cliScratch(context);
  const spec = { conversations: [conversation("conv-a", [generation("a")])] };
  work.writeConfig({ homes: [{ home: homeWith(spec).home }, { home: homeWith(spec).home }] });
  work.sync();
  assert.equal(readOutbox(work.dataDir).length, 1);
});

test("a generation read with other usage replaces its event, and a backfill gives the same events", (context) => {
  const work = cliScratch(context);
  const write = (input_tokens, lastModified) =>
    antigravityRoot(work.antigravityRoot, {
      conversations: [conversation("conv-a", [generation("a", { usage: agyUsage({ input_tokens }) })])],
      summaries: [{ id: "conv-a", lastModified }],
    });
  const stored = () => readOutbox(work.dataDir).map((event) => [event.message_id, event.input_tokens, event.ts]);

  write(10, "2026-12-07 10:00:00+00:00");
  assert.match(work.sync(), /new=1 /);
  write(25, "2026-12-07 11:00:00+00:00");
  assert.match(work.sync(), /changed=1 /);
  assert.deepEqual(stored(), [["a", 25, iso(FIRST)]]);
  assert.match(work.sync("backfill"), /new=0 changed=0 unchanged=1/);
  assert.deepEqual(stored(), [["a", 25, iso(FIRST)]]);
});

// The store as the agent left it before unit 0009: the effort in the name, and no subagent.
function storeAsBefore(dataDir, stored) {
  mkdirSync(dataDir, { recursive: true });
  const store = new LocalStore({ dataDir });
  try {
    for (const item of stored) store.record(item);
  } finally {
    store.close();
  }
}

test("a backfill updates the events stored before under their keys, and adds none", (context) => {
  const work = cliScratch(context);
  const conversations = [
    conversation("conv-main", [generation("main")]),
    conversation("conv-sub", [subagentGeneration("sub")]),
    conversation("conv-claude", [generation("claude", { model: "claude-sonnet-5-5-low" })]),
  ];
  antigravityRoot(work.antigravityRoot, { conversations });
  const overrides = work.writeOverrides({ "anthropic/claude-sonnet-5-5": { input: 3, output: 15, cache_read: 0.3 } });
  work.writeConfig({ pricing: { overrides } });

  const before = (session_id, message_id, over) => ({
    harness: "antigravity", device: "testdev", session_id, message_id, ts: iso(FIRST), provider: "google",
    model: "gemini-4-hydrogen", agent: null, project: "/work", git_branch: null, is_sidechain: false,
    run: session_id, role: null, input_tokens: 3511, output_tokens: 200, reasoning_tokens: 700,
    cache_read_tokens: 83321, cache_write_5m_tokens: 0, cache_write_1h_tokens: 0, billing: "free",
    priced_by: "override", priced_at: "2026-12-01T00:00:00.000Z", cost_usd: 0,
    // With a home, as unit 0022 records it: without one the backfill would change all three by adding it.
    home: work.home, ...over,
  });
  // A valuation no table here would give, to see that it is kept.
  const valuation = {
    cost_usd: 123, rate_input: 7, rate_output: 8, rate_cache_read: 9, priced_at: "2026-12-01T00:00:00.000Z",
  };
  storeAsBefore(work.dataDir, [
    before("conv-main", "main"),
    before("conv-sub", "sub", valuation),
    before("conv-claude", "claude", {
      provider: "anthropic", model: "claude-sonnet-5-5-low", priced_by: "none", cost_usd: 0,
    }),
  ]);
  const keys = () => readOutbox(work.dataDir).map((event) => event.pk).sort();
  const keysBefore = keys();

  assert.match(work.sync("backfill"), /new=0 changed=2 unchanged=1/);
  assert.deepEqual(keys(), keysBefore);
  const byId = new Map(readOutbox(work.dataDir).map((event) => [event.message_id, event]));
  const sub = byId.get("sub");
  assert.deepEqual(attribution(sub), ["research", "research", true]);
  assert.deepEqual(Object.fromEntries(Object.keys(valuation).map((field) => [field, sub[field]])), valuation);
  const claude = byId.get("claude");
  assert.deepEqual([claude.model, claude.priced_by], ["claude-sonnet-5-5", "override"]);
  // 3511 input, 200 output and 700 reasoning at the output rate, 83321 read from the cache.
  const cost = (3511 * 3 + (200 + 700) * 15 + 83321 * 0.3) / 1e6;
  assert.ok(Math.abs(claude.cost_usd - cost) < 1e-6, `cost ${claude.cost_usd}`);
});
