// junie.test.js: the Junie source (feature 0001), on sessions built in
// temporary directories.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync, chmodSync, linkSync, mkdtempSync, mkdirSync, realpathSync, rmSync, renameSync, statSync, symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { extractJunie, listSessions } from "../src/sources/junie.js";
import { providerFromModel } from "../src/sources/model-vendor.js";
import { loadPricing } from "../src/pricing.js";
import { projectRootOf } from "../src/project.js";
import { junieSession, junieUsage, readOutbox, responseLine, scratch, table } from "./helpers.js";

const TMP = [];
// realpath: tmpdir() may itself be a symlink (macOS), and paths are compared.
const mkTmp = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "harness-usage-junie-")));
  TMP.push(dir);
  return dir;
};
after(() => {
  for (const dir of TMP) rmSync(dir, { recursive: true, force: true });
});

const ID = "session-261203-170829-abcd";
const CREATED_AT = Date.parse("2026-12-03T16:08:29Z");
const meta = { createdAt: CREATED_AT, projectDir: "/work" };
const REVIEWER = { kind: "CustomAgent", id: "r1", name: "reviewer" };

function memoryStore() {
  const cursors = new Map();
  return {
    cursors,
    getFileCursor: (path) => cursors.get(path) ?? null,
    setFileCursor: (path, cursor) => cursors.set(path, cursor),
  };
}

const configFor = (root, over = {}) => ({ sources: { junie: { root } }, homes: [], ...over });

async function extract(config, store = memoryStore(), full = false) {
  const events = [];
  for await (const event of extractJunie({ store, config, full })) events.push(event);
  return events;
}

// A root with one session of the given lines, with a summary naming `meta`.
function rootWith(events, session = {}) {
  const root = mkTmp();
  junieSession(root, { id: ID, events, summary: meta, ...session });
  return root;
}

const lineBytes = (line) => Buffer.byteLength(JSON.stringify(line)) + 1;

test("one event per modelUsage entry, keyed by the line's byte offset and the entry's index", async () => {
  const setup = { kind: "SystemMessageEvent", text: "é" };
  const line = responseLine({ modelUsage: [junieUsage(), junieUsage({ model: "claude-sonnet-5" })] });
  const events = await extract(configFor(rootWith([setup, line])));
  assert.deepEqual(
    events.map((event) => [event.harness, event.session_id, event.message_id, event.model, event.provider]),
    [
      ["junie", ID, `${lineBytes(setup)}:0`, "gpt-6-luna", "openai"],
      ["junie", ID, `${lineBytes(setup)}:1`, "claude-sonnet-5", "anthropic"],
    ],
  );
});

test("tokens map onto the canonical counters, a missing one as 0", async () => {
  const lines = [responseLine(), responseLine({ modelUsage: [{ model: "gpt-6-luna" }] })];
  const tokens = (event) => [
    event.input_tokens, event.cache_read_tokens, event.cache_write_5m_tokens, event.output_tokens,
    event.reasoning_tokens, event.cache_write_1h_tokens,
  ];
  assert.deepEqual((await extract(configFor(rootWith(lines)))).map(tokens), [
    [100, 1000, 20, 10, 0, 0],
    [0, 0, 0, 0, 0, 0],
  ]);
});

test("the provider comes from the model name", () => {
  const expected = {
    "claude-opus-5": "anthropic", "gpt-6-luna": "openai", o1: "openai", o3: "openai", "o4-mini": "openai",
    "gemini-4-neon": "google", "glm-5": null, "opus-x": null,
  };
  for (const [model, provider] of Object.entries(expected)) assert.equal(providerFromModel(model), provider, model);
  assert.equal(providerFromModel(null), null);
});

test("the two dated gpt-4.1 names are priced at the undated rates by the bundled overrides", async () => {
  const dir = mkTmp();
  const modelsJsonPath = join(dir, "models.json");
  const rates = { input: 2, output: 8, cache_read: 0.5 };
  const miniRates = { input: 0.4, output: 1.6, cache_read: 0.1 };
  writeFileSync(modelsJsonPath, JSON.stringify(table({ "openai/gpt-4.1": rates, "openai/gpt-4.1-mini": miniRates })));
  const pricing = await loadPricing({ modelsJsonPath });
  const usage = ["gpt-4.1-2025-04-14", "gpt-4.1-mini-2025-04-14"].map((model) => junieUsage({ model }));
  const events = await extract(configFor(rootWith([responseLine({ modelUsage: usage })])));
  for (const [index, base] of ["openai/gpt-4.1", "openai/gpt-4.1-mini"].entries()) {
    const dated = pricing.price(events[index], "free");
    const undated = pricing.price({ ...events[index], model: base.slice("openai/".length) }, "free");
    assert.equal(dated.priced_by, "override");
    assert.equal(dated.cost_usd, undated.cost_usd);
    assert.ok(dated.cost_usd > 0);
  }
});

test("ts is the response line's own timestampMs, in any time zone and on a re-read", async (context) => {
  const later = Date.parse("2026-12-03T16:18:02.345Z");
  const root = rootWith([responseLine(), responseLine({ timestampMs: later })]);
  const store = memoryStore();
  const first = await extract(configFor(root), store);
  assert.deepEqual(first.map((event) => event.ts), ["2026-12-03T16:15:00.000Z", "2026-12-03T16:18:02.345Z"]);
  assert.deepEqual(await extract(configFor(root), store), []);
  const before = process.env.TZ;
  context.after(() => (before === undefined ? delete process.env.TZ : (process.env.TZ = before)));
  process.env.TZ = "Pacific/Chatham";
  assert.deepEqual(await extract(configFor(root), store, true), first);
});

test("a response line without a finite numeric timestampMs is dropped", async () => {
  // null is also what JSON makes of a number that is not finite.
  const lines = [null, "1796314500000", 1e20].map((timestampMs) => responseLine({ timestampMs }));
  const { timestampMs, ...untimed } = responseLine();
  const events = await extract(configFor(rootWith([...lines, untimed, responseLine()])));
  assert.equal(events.length, 1);
});

test("project is the repository root of projectDir, git_branch null", async () => {
  const repo = mkTmp();
  mkdirSync(join(repo, ".git"));
  mkdirSync(join(repo, "sub"));
  const projectDir = join(repo, "sub");
  const root = rootWith([responseLine()], { summary: { createdAt: CREATED_AT, projectDir } });
  projectRootOf.cache.clear();
  const [event] = await extract(configFor(root));
  assert.deepEqual([event.project, event.git_branch], [repo, null]);
  const [raw] = await extract(configFor(root, { project: { detectRoot: false } }));
  assert.equal(raw.project, projectDir);
});

test("createdAt and projectDir come from index.jsonl without a summary, and the summary wins", async () => {
  const indexOnly = rootWith([responseLine()], {
    summary: undefined,
    index: { createdAt: CREATED_AT, projectDir: "/from-index" },
  });
  assert.deepEqual(
    (await extract(configFor(indexOnly))).map((event) => [event.project, event.ts]),
    [["/from-index", "2026-12-03T16:15:00.000Z"]],
  );
  const both = rootWith([responseLine()], { index: { createdAt: 0, projectDir: "/from-index" } });
  assert.equal((await extract(configFor(both)))[0].project, "/work");
});

test("agent is the agent's name, and every agent but the main one is a sidechain", async () => {
  const events = await extract(configFor(rootWith([responseLine(), responseLine({ agent: REVIEWER })])));
  assert.deepEqual(events.map((event) => [event.agent, event.is_sidechain]), [["main", false], ["reviewer", true]]);
});

test("a run reads only what was added, and leaves an unterminated line for the next", async () => {
  const root = rootWith([responseLine()]);
  const path = join(root, ID, "events.jsonl");
  const store = memoryStore();
  await extract(configFor(root), store);
  const next = JSON.stringify(responseLine({ timestampMs: Date.parse("2026-12-03T16:20:00Z") }));
  appendFileSync(path, next); // whole JSON, but no newline yet
  assert.deepEqual(await extract(configFor(root), store), []);
  appendFileSync(path, "\n");
  const added = await extract(configFor(root), store);
  assert.deepEqual(added.map((event) => event.message_id), [`${lineBytes(responseLine())}:0`]);
});

test("a file reached by two paths is read once, under the path without a symlink", async () => {
  const root = rootWith([responseLine()]);
  // Names on both sides of the real one, so that readdir order cannot decide.
  symlinkSync(join(root, ID), join(root, "session-000000-000000-alias"));
  symlinkSync(join(root, ID), join(root, "session-999999-999999-alias"));
  const store = memoryStore();
  const events = await extract(configFor(root), store);
  assert.deepEqual(events.map((event) => event.session_id), [ID]);
  assert.deepEqual([...store.cursors.keys()], [join(root, ID, "events.jsonl")]);
});

// A session of one response kept outside an empty sessions root, for links into
// the root to reach.
function sessionOutsideRoot(name = ID) {
  const dir = mkTmp();
  const root = join(dir, "sessions");
  mkdirSync(root);
  const eventsPath = junieSession(join(dir, "elsewhere"), { id: name, events: [responseLine()], summary: meta });
  return { dir, root, session: join(dir, "elsewhere", name), eventsPath };
}

const keysOf = (events) => events.map((event) => `${event.session_id}/${event.message_id}`);
const appendResponse = (eventsPath) => appendFileSync(eventsPath, `${JSON.stringify(responseLine())}\n`);

test("a renamed link to a session keeps its session id and resume point", async () => {
  const { root, session, eventsPath } = sessionOutsideRoot();
  const link = join(root, ID);
  symlinkSync(session, link);
  const store = memoryStore();
  assert.deepEqual(keysOf(await extract(configFor(root), store)), [`${ID}/0:0`]);
  renameSync(link, join(root, "session-261203-170829-zzzz"));
  appendResponse(eventsPath);
  assert.deepEqual(keysOf(await extract(configFor(root), store)), [`${ID}/${lineBytes(responseLine())}:0`]);
  assert.deepEqual([...store.cursors.keys()], [eventsPath]);
});

test("a link replaced by one through a second link keeps the session id and resume point", async () => {
  const { dir, root, session, eventsPath } = sessionOutsideRoot();
  const link = join(root, ID);
  symlinkSync(session, link);
  const store = memoryStore();
  assert.deepEqual(keysOf(await extract(configFor(root), store)), [`${ID}/0:0`]);
  rmSync(link);
  symlinkSync(session, join(dir, "second-link"));
  symlinkSync(join(dir, "second-link"), join(root, "session-261203-170829-zzzz"));
  appendResponse(eventsPath);
  assert.deepEqual(keysOf(await extract(configFor(root), store)), [`${ID}/${lineBytes(responseLine())}:0`]);
  assert.deepEqual([...store.cursors.keys()], [eventsPath]);
});

test("a link's own name is the session id when its directory is not named as a session", async () => {
  for (const name of ["kept-session", "session-"]) {
    const { root, session } = sessionOutsideRoot(name);
    symlinkSync(session, join(root, ID));
    assert.deepEqual(keysOf(await extract(configFor(root))), [`${ID}/0:0`], name);
  }
});

test("a session reached without a symlink keeps its session id and resume point", async () => {
  const root = rootWith([responseLine()]);
  const eventsPath = join(root, ID, "events.jsonl");
  const store = memoryStore();
  const { ino, size } = statSync(eventsPath);
  store.setFileCursor(eventsPath, { inode: ino, offset: size });
  assert.deepEqual(await extract(configFor(root), store), []);
  appendResponse(eventsPath);
  assert.deepEqual(keysOf(await extract(configFor(root), store)), [`${ID}/${lineBytes(responseLine())}:0`]);
  assert.deepEqual([...store.cursors.keys()], [eventsPath]);
});

test("a link of any name to a session directory is read under the directory's name", async () => {
  const { root, session, eventsPath } = sessionOutsideRoot();
  symlinkSync(session, join(root, "alias"));
  symlinkSync(sessionOutsideRoot("kept-session").session, join(root, "other-alias"));
  const store = memoryStore();
  assert.deepEqual(keysOf(await extract(configFor(root), store)), [`${ID}/0:0`]);
  assert.deepEqual([...store.cursors.keys()], [eventsPath]);
});

// Roots that list a session's log under a path that is not its real one, through no link of the session's entry.
const LISTED_ELSEWHERE = {
  "a relative root": () => relative(process.cwd(), rootWith([responseLine()])),
  "a symlinked root": () => {
    const link = join(mkTmp(), "sessions");
    symlinkSync(rootWith([responseLine()]), link);
    return link;
  },
  "a linked events.jsonl": () => {
    const root = rootWith([]);
    const kept = junieSession(mkTmp(), { id: ID, events: [responseLine()] });
    rmSync(join(root, ID, "events.jsonl"));
    symlinkSync(kept, join(root, ID, "events.jsonl"));
    return root;
  },
};

for (const [name, makeRoot] of Object.entries(LISTED_ELSEWHERE)) {
  test(`a resume point stored under the listed path is taken over, for ${name}`, async () => {
    const root = makeRoot();
    const listedPath = join(root, ID, "events.jsonl");
    const store = memoryStore();
    const { ino, size } = statSync(listedPath);
    store.setFileCursor(listedPath, { inode: ino, offset: size });
    assert.deepEqual(await extract(configFor(root), store), []);
    assert.ok(store.cursors.has(realpathSync(listedPath)), "stored under the real path with nothing appended");
    appendResponse(listedPath);
    const added = keysOf(await extract(configFor(realpathSync(root)), store));
    assert.deepEqual(added, [`${ID}/${lineBytes(responseLine())}:0`]);
  });
}

test("a link to a regular file is no session, and hides none", async () => {
  const dir = mkTmp();
  const root = join(dir, "sessions");
  mkdirSync(root);
  const log = join(dir, "session-log");
  const eventsPath = junieSession(join(dir, "elsewhere"), { id: ID, summary: meta });
  writeFileSync(log, `${JSON.stringify(responseLine())}\n`);
  rmSync(eventsPath);
  symlinkSync(log, eventsPath);
  symlinkSync(join(dir, "elsewhere", ID), join(root, ID));
  // Listed before the session, and leading to the same file as its events.jsonl.
  symlinkSync(log, join(root, "alias"));
  symlinkSync(log, join(root, "session-261203-190000-file"));
  assert.deepEqual((await listSessions(root)).map((session) => session.sessionId), [ID]);
  assert.deepEqual(keysOf(await extract(configFor(root))), [`${ID}/0:0`]);
});

test("the first run reads every session on disk", async () => {
  const root = rootWith([responseLine()]);
  junieSession(root, { id: "session-260826-090000-old", events: [responseLine()], summary: meta });
  assert.equal((await extract(configFor(root))).length, 2);
});

test("what is not a response gives no events and no error", async () => {
  const root = rootWith([
    { kind: "TaskStartedEvent" },
    "not json",
    "null",
    { kind: "SessionA2uxEvent", event: { agentEvent: { kind: "LlmResponseMetadataEvent" } } },
    responseLine({ modelUsage: [null] }),
  ]);
  mkdirSync(join(root, "session-261203-180000-empty"));
  assert.deepEqual(await extract(configFor(root)), []);
  assert.deepEqual(await extract(configFor(join(root, "missing"))), []);
});

test("without createdAt a session gives nothing, and is read once there is one", async () => {
  const root = rootWith([responseLine()], { summary: undefined });
  const store = memoryStore();
  assert.deepEqual(await extract(configFor(root), store), []);
  // Junie may write a new session's events before it names the session anywhere.
  writeFileSync(join(root, ID, "summary.json"), JSON.stringify(meta));
  assert.equal((await extract(configFor(root), store)).length, 1);
});

// --- extra homes -----------------------------------------------------------

function homeWithSessions() {
  const home = mkTmp();
  const root = join(home, ".junie", "sessions");
  mkdirSync(root, { recursive: true });
  return { home, root };
}

const homesConfig = (...homes) => configFor(join(mkTmp(), "none"), { homes });

test("a home's sessions are filed under the home's project", async () => {
  const { home, root } = homeWithSessions();
  junieSession(root, { id: ID, events: [responseLine()], summary: meta });
  const events = await extract(homesConfig({ home, project: "sandbox" }));
  assert.deepEqual(events.map((event) => [event.session_id, event.project]), [[ID, "sandbox"]]);
});

test("a home's file that is a symlink out of the home is not read", async () => {
  const outside = mkTmp();
  junieSession(outside, { id: ID, events: [responseLine()], summary: meta, index: meta });
  for (const name of ["events.jsonl", "summary.json", "index.jsonl"]) {
    const { home, root } = homeWithSessions();
    const index = name === "index.jsonl" ? meta : undefined;
    junieSession(root, { id: ID, events: [responseLine()], summary: index ? undefined : meta, index });
    const path = name === "index.jsonl" ? join(root, name) : join(root, ID, name);
    const target = name === "index.jsonl" ? join(outside, name) : join(outside, ID, name);
    rmSync(path);
    symlinkSync(target, path);
    assert.deepEqual(await extract(homesConfig({ home })), [], name);
  }
});

test("a home whose .junie links out of it gives nothing", async () => {
  const outside = homeWithSessions();
  junieSession(outside.root, { id: ID, events: [responseLine()], summary: meta });
  const home = mkTmp();
  symlinkSync(join(outside.home, ".junie"), join(home, ".junie"));
  assert.deepEqual(await extract(homesConfig({ home })), []);
});

test("a home's record out of bounds is dropped, the rest of the session kept", async () => {
  const { home, root } = homeWithSessions();
  const lines = [
    responseLine({ modelUsage: [junieUsage({ inputTokens: 2e9 }), junieUsage({ model: "x\u0000" })] }),
    responseLine({ modelUsage: [junieUsage({ inputTokens: "5" })] }),
    responseLine(),
  ];
  junieSession(root, { id: ID, events: lines, summary: meta });
  assert.equal((await extract(homesConfig({ home }))).length, 1);
});

const asRoot = process.getuid?.() === 0; // root reads a file whatever its mode

test("a home's unreadable file is skipped and the other sessions are read", { skip: asRoot }, async (context) => {
  const { home, root } = homeWithSessions();
  const locked = junieSession(root, { id: ID, events: [responseLine()], summary: meta });
  junieSession(root, { id: "session-261203-190000-ok", events: [responseLine()], summary: meta });
  chmodSync(locked, 0o000);
  context.after(() => chmodSync(locked, 0o600));
  const store = memoryStore();
  const events = await extract(homesConfig({ home }), store);
  assert.deepEqual(events.map((event) => event.session_id), ["session-261203-190000-ok"]);
  assert.equal(store.cursors.has(locked), false);
});

test("a home's link is read under its real path, unless that lies outside the home", async () => {
  const { home, root } = homeWithSessions();
  const inside = junieSession(join(home, "kept"), { id: ID, events: [responseLine()], summary: meta });
  symlinkSync(join(home, "kept", ID), join(root, "session-261203-170829-zzzz"));
  const outside = sessionOutsideRoot("session-261203-190000-away");
  symlinkSync(outside.session, join(root, "session-261203-190000-away"));
  const store = memoryStore();
  assert.deepEqual(keysOf(await extract(homesConfig({ home }), store)), [`${ID}/0:0`]);
  assert.deepEqual([...store.cursors.keys()], [inside]);
});

test("a home reached through a second entry is read once", async () => {
  const { home, root } = homeWithSessions();
  junieSession(root, { id: ID, events: [responseLine()], summary: meta });
  const alias = join(mkTmp(), "alias");
  symlinkSync(home, alias);
  assert.equal((await extract(homesConfig({ home }, { home: alias }))).length, 1);
});

// --- configuration, through the CLI ----------------------------------------

test("enabled and billing of the source apply to the device and to the homes", (context) => {
  const workspace = scratch();
  context.after(() => workspace.cleanup());
  const home = join(workspace.dir, "home");
  const homeRoot = join(home, ".junie", "sessions");
  junieSession(workspace.junieRoot, { id: ID, events: [responseLine()], summary: meta });
  junieSession(homeRoot, { id: "session-261203-190000-home", events: [responseLine()], summary: meta });

  workspace.writeConfig({ homes: [{ home }], sources: { junie: { enabled: false } } });
  assert.equal(workspace.run("sync", "--no-ship").code, 0);
  assert.deepEqual(readOutbox(workspace.dataDir), []);

  workspace.writeConfig({ homes: [{ home }], sources: { junie: { billing: "api" } } });
  assert.equal(workspace.run("sync", "--no-ship").code, 0);
  assert.deepEqual(readOutbox(workspace.dataDir).map((event) => event.billing), ["api", "api"]);
});

test("a file reached from the device's root and from a home is read once, by the device", async () => {
  const home = mkTmp();
  const own = join(home, "sessions-kept-elsewhere");
  junieSession(own, { id: ID, events: [responseLine()], summary: meta });
  mkdirSync(join(home, ".junie", "sessions"), { recursive: true });
  symlinkSync(join(own, ID), join(home, ".junie", "sessions", ID));
  const store = memoryStore();
  const events = await extract(configFor(own, { homes: [{ home, project: "sandbox" }] }), store);
  assert.deepEqual(events.map((event) => event.project), ["/work"]);
  assert.deepEqual([...store.cursors.keys()], [join(own, ID, "events.jsonl")]);
});

test("a response or an entry without the expected shape gives no event", async () => {
  const entries = [{}, [], { inputTokens: 5 }, { model: "" }, { model: 5 }];
  const root = rootWith([
    responseLine({ modelUsage: entries }),
    responseLine({ agent: null }),
    responseLine({ agent: { name: "main" } }),
    responseLine({ agent: { kind: "MainAgent" } }),
    responseLine({ modelUsage: [...entries, junieUsage()] }),
  ]);
  const events = await extract(configFor(root));
  assert.deepEqual(events.map((event) => [event.model, event.message_id.split(":")[1]]), [["gpt-6-luna", "5"]]);
});

test("hard links to one file have one resume point, the first input's", async () => {
  const own = rootWith([responseLine()]);
  const { home, root } = homeWithSessions();
  mkdirSync(join(root, ID));
  writeFileSync(join(root, ID, "summary.json"), JSON.stringify(meta));
  linkSync(join(own, ID, "events.jsonl"), join(root, ID, "events.jsonl"));
  const store = memoryStore();
  const events = await extract(configFor(own, { homes: [{ home, project: "sandbox" }] }), store);
  assert.deepEqual(events.map((event) => event.project), ["/work"]);
  assert.deepEqual([...store.cursors.keys()], [join(own, ID, "events.jsonl")]);
});
