// runs.test.js: the run and the role of every usage event (feature 0012), per source, on files built in
// temporary directories.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeEvent } from "../src/record.js";
import { wellFormed } from "../src/homes.js";
import { LocalStore } from "../src/local-store.js";
import { extractClaudeCode } from "../src/sources/claude-code.js";
import { extractOpenCode } from "../src/sources/opencode.js";
import { extractCodex } from "../src/sources/codex.js";
import { extractJunie } from "../src/sources/junie.js";
import { extractAntigravity } from "../src/sources/antigravity.js";
import {
  CODEX_SESSION, JUNIE_MAIN, agyGeneration, agyMetadata, antigravityRoot, codexRollout, codexSessionMeta,
  codexTurnContext, codexUsageRecord, event, junieSession, junieUsage, ocData1, ocData2, openCodeDb, readOutbox,
  responseLine, scratch,
} from "./helpers.js";

const TMP = [];
const mkTmp = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "harness-usage-runs-")));
  TMP.push(dir);
  return dir;
};
after(() => {
  for (const dir of TMP) rmSync(dir, { recursive: true, force: true });
});

async function collect(generator) {
  const out = [];
  for await (const item of generator) out.push(item);
  return out;
}

const runAndRole = (events) => events.map((item) => [item.run, item.role]);

test("makeEvent keeps run and role and turns an empty one into null", () => {
  const kept = makeEvent(event({ run: "r1", role: "implementer" }));
  assert.deepEqual([kept.run, kept.role], ["r1", "implementer"]);
  const empty = makeEvent(event({ run: "", role: "" }));
  assert.deepEqual([empty.run, empty.role], [null, null]);
  assert.deepEqual([makeEvent(event()).run, makeEvent(event()).role], [null, null]);
});

test("wellFormed refuses a run over 200 bytes and a role over 500", () => {
  assert.equal(wellFormed(makeEvent(event({ run: "r".repeat(200), role: "x".repeat(500) }))), true);
  assert.equal(wellFormed(makeEvent(event({ run: "r".repeat(201) }))), false);
  assert.equal(wellFormed(makeEvent(event({ role: "x".repeat(501) }))), false);
});

// --- Claude Code ---------------------------------------------------------------

function ccScratch() {
  const dir = mkTmp();
  const root = join(dir, "cc");
  mkdirSync(join(root, "proj", "sess1", "subagents"), { recursive: true });
  const store = new LocalStore({ dataDir: join(dir, "data") });
  const config = { sources: { "claude-code": { root } }, homes: [] };
  const main = join(root, "proj", "sess1.jsonl");
  return { dir, root, store, config, main, subagents: join(root, "proj", "sess1", "subagents") };
}

const ccAssistant = (requestId, over = {}) => ({
  type: "assistant",
  uuid: `u-${requestId}`,
  requestId,
  sessionId: "sess1",
  timestamp: "2026-09-01T10:00:00Z",
  cwd: "/p",
  message: { model: "claude-sonnet-5", usage: { input_tokens: 100, output_tokens: 10 } },
  ...over,
});
const lines = (records) => records.map((record) => JSON.stringify(record) + "\n").join("");

test("CC: a main session's run is its session and its role the agent it was started with", async () => {
  const fixture = ccScratch();
  writeFileSync(fixture.main, lines([{ type: "agent-setting", agentSetting: "planner", sessionId: "sess1" },
    ccAssistant("r1")]));
  const events = await collect(extractClaudeCode({ store: fixture.store, config: fixture.config }));
  assert.deepEqual(runAndRole(events), [["sess1", "planner"]]);
});

test("CC: a main session without an agent-setting record has no role", async () => {
  const fixture = ccScratch();
  writeFileSync(fixture.main, lines([ccAssistant("r1")]));
  assert.deepEqual(runAndRole(await collect(extractClaudeCode({ store: fixture.store, config: fixture.config }))),
    [["sess1",
    null]]);
});

test("CC: the role is the first agent-setting before the first usage event, and survives a resume", async () => {
  const fixture = ccScratch();
  writeFileSync(
    fixture.main,
    lines([
      { type: "agent-setting", agentSetting: "planner" },
      ccAssistant("r1"),
      { type: "agent-setting", agentSetting: "other" },
    ]),
  );
  assert.deepEqual(runAndRole(await collect(extractClaudeCode({ store: fixture.store, config: fixture.config }))),
    [["sess1",
    "planner"]]);
  appendFileSync(fixture.main, lines([{ type: "agent-setting", agentSetting: "later" }, ccAssistant("r2")]));
  const resumed = await collect(extractClaudeCode({ store: fixture.store, config: fixture.config }));
  assert.deepEqual(runAndRole(resumed), [["sess1", "planner"]]);
  assert.deepEqual(resumed.map((item) => item.message_id), ["r2"]);
});

test("CC: a subagent's run is its transcript's agent id and its role the agentType of its meta file", async () => {
  const fixture = ccScratch();
  writeFileSync(join(fixture.subagents, "agent-a1.jsonl"), lines([ccAssistant("r1", { isSidechain: true })]));
  writeFileSync(join(fixture.subagents, "agent-a1.meta.json"), JSON.stringify({ agentType: "reviewer" }));
  writeFileSync(join(fixture.subagents, "agent-a2.jsonl"), lines([ccAssistant("r2", { isSidechain: true })]));
  const events = await collect(extractClaudeCode({ store: fixture.store, config: fixture.config }));
  assert.deepEqual(
    events.map((item) => [item.session_id, item.run, item.role]).sort(),
    [["sess1", "a1", "reviewer"], ["sess1", "a2", null]],
  );
});

test("CC: a home's meta file that links outside the home is ignored", async () => {
  const dir = mkTmp();
  const home = join(dir, "home");
  const sub = join(home, ".claude", "projects", "proj", "sess1", "subagents");
  mkdirSync(sub, { recursive: true });
  writeFileSync(join(dir, "outside.json"), JSON.stringify({ agentType: "stolen" }));
  writeFileSync(join(sub, "agent-a1.jsonl"), lines([ccAssistant("r1", { isSidechain: true })]));
  symlinkSync(join(dir, "outside.json"), join(sub, "agent-a1.meta.json"));
  const store = new LocalStore({ dataDir: join(dir, "data") });
  const config = {
    sources: { "claude-code": { root: join(dir, "none") } },
    homes: [{ home, project: "container" }],
  };
  const events = await collect(extractClaudeCode({ store, config }));
  assert.deepEqual(runAndRole(events), [["a1", null]]);
});

// --- OpenCode ------------------------------------------------------------------

const ocConfig = (path) => ({ sources: { opencode: { db: path } }, homes: [] });

test("OpenCode 1.x: the run is the session and the role the agent of its first assistant message", async () => {
  const dir = mkTmp();
  const path = openCodeDb(join(dir, "oc.db"), {
    sessions: [{ id: "ses_a" }, { id: "ses_child", parent_id: "ses_a" }],
    messages: [
      { id: "m1", session_id: "ses_a", time_created: 1, time_updated: 1, data: ocData1({ agent: "reviewer" }) },
      { id: "m2", session_id: "ses_a", time_created: 2, time_updated: 2, data: ocData1({ agent: "compaction" }) },
      { id: "m3", session_id: "ses_child", time_created: 3, time_updated: 3, data: ocData1({ agent: "explore",
        mode: "x" }) },
      { id: "m4", session_id: "ses_child", time_created: 4, time_updated: 4, data: ocData1({ agent: undefined,
        mode: "build" }) },
    ],
  });
  const events = await collect(extractOpenCode({ store: new LocalStore({ dataDir: join(dir, "d") }),
    config: ocConfig(path) }));
  assert.deepEqual(
    events.map((item) => [item.message_id, item.run, item.role]),
    [["m1", "ses_a", "reviewer"], ["m2", "ses_a", "reviewer"], ["m3", "ses_child", "explore"], ["m4", "ses_child",
      "explore"]],
  );
});

test("OpenCode 2.x: the same, read from session_message", async () => {
  const dir = mkTmp();
  const path = openCodeDb(join(dir, "oc.db"), {
    v1: false,
    v2: true,
    sessionsV2: [{ id: "ses_a" }],
    messagesV2: [
      { id: "m1", session_id: "ses_a", time_created: 1, time_updated: 1, data: ocData2({ agent: "planner" }) },
      { id: "m2", session_id: "ses_a", time_created: 2, time_updated: 2, data: ocData2({ agent: "compaction" }) },
    ],
  });
  const events = await collect(extractOpenCode({ store: new LocalStore({ dataDir: join(dir, "d") }),
    config: ocConfig(path) }));
  assert.deepEqual(runAndRole(events), [["ses_a", "planner"], ["ses_a", "planner"]]);
});

test("OpenCode converted: a session's role is that of its first message over both parts", async () => {
  const dir = mkTmp();
  const path = openCodeDb(join(dir, "oc.db"), {
    v1: true,
    v2: true,
    sessions: [{ id: "ses_a" }],
    sessionsV2: [{ id: "ses_a" }],
    messages: [{ id: "m1", session_id: "ses_a", time_created: 1, time_updated: 1,
      data: ocData1({ agent: "reviewer" }) }],
    messagesV2: [{ id: "m2", session_id: "ses_a", time_created: 2, time_updated: 2,
      data: ocData2({ agent: "compaction" }) }],
  });
  const events = await collect(extractOpenCode({ store: new LocalStore({ dataDir: join(dir, "d") }),
    config: ocConfig(path) }));
  assert.deepEqual(runAndRole(events), [["ses_a", "reviewer"], ["ses_a", "reviewer"]]);
});

// --- Codex, Junie, Antigravity ---------------------------------------------------

function memoryStore() {
  const cursors = new Map();
  const values = new Map();
  return {
    getFileCursor: (path) => cursors.get(path) ?? null,
    setFileCursor: (path, cursor) => cursors.set(path, cursor),
    getKV: (key) => values.get(key) ?? null,
    setKV: (key, value) => values.set(key, String(value)),
  };
}

test("Codex: the run is the thread, the session where the record has none, and a main session has no role",
  async () => {
  const root = mkTmp();
  codexRollout(root, {
    lines: [
      codexSessionMeta(),
      codexTurnContext(),
      codexUsageRecord({ response_id: "resp_1" }),
      codexUsageRecord({ response_id: "resp_2", thread_id: undefined }),
    ],
  });
  const events = await collect(extractCodex({ store: memoryStore(), config: { sources: { codex: { root } },
    homes: [] } }));
  assert.deepEqual(runAndRole(events), [[CODEX_SESSION, null], [CODEX_SESSION, null]]);
});

test("Codex: a subagent's run is its thread and its role the agent_role of its session_meta", async () => {
  const root = mkTmp();
  const thread = "01a250c8-0000-7000-8000-000000000002";
  const source = { subagent: { thread_spawn: { agent_role: "reviewer" } } };
  codexRollout(root, {
    lines: [codexSessionMeta({ source }), codexTurnContext(), codexUsageRecord({ thread_id: thread })],
  });
  const events = await collect(extractCodex({ store: memoryStore(), config: { sources: { codex: { root } },
    homes: [] } }));
  assert.deepEqual(runAndRole(events), [[thread, "reviewer"]]);
});

test("Junie: the run is the agent's id and the role its name", async () => {
  const root = mkTmp();
  const reviewer = { kind: "CustomAgent", id: "r1", name: "reviewer" };
  junieSession(root, {
    id: "session-261203-170829-abcd",
    events: [responseLine(), responseLine({ agent: reviewer }), responseLine({ agent: { kind: "CustomAgent",
      name: "x" } })],
    summary: { createdAt: Date.parse("2026-12-03T16:08:29Z"), projectDir: "/work" },
  });
  const events = await collect(extractJunie({ store: memoryStore(), config: { sources: { junie: { root } },
    homes: [] } }));
  assert.deepEqual(runAndRole(events), [[JUNIE_MAIN.id, "main"], ["r1", "reviewer"], [null, "x"]]);
});

test("Antigravity: the run is the conversation and a main conversation has no role", async () => {
  const root = antigravityRoot(mkTmp(), {
    conversations: [
      {
        id: "conv-a",
        steps: [{ idx: 0, seconds: Date.parse("2026-12-07T10:00:00Z") / 1000 }],
        generations: [agyGeneration({ responseId: "resp-1" })],
      },
    ],
  });
  const events = await collect(extractAntigravity({ store: memoryStore(), config: { sources: { antigravity: { root } },
    homes: [] } }));
  assert.deepEqual(runAndRole(events), [["conv-a", null]]);
});

test("Antigravity: a subagent's run is its own conversation and its role its subagent_type", async () => {
  const root = antigravityRoot(mkTmp(), {
    conversations: [
      {
        id: "conv-sub",
        steps: [{ idx: 0, seconds: Date.parse("2026-12-07T10:00:00Z") / 1000 }],
        generations: [agyGeneration({
          responseId: "resp-1",
          extra: [agyMetadata("parent_cascade_id", "conv-a"), agyMetadata("subagent_type", "research")],
        })],
      },
    ],
  });
  const events = await collect(extractAntigravity({ store: memoryStore(), config: { sources: { antigravity: { root } },
    homes: [] } }));
  assert.deepEqual(runAndRole(events), [["conv-sub", "research"]]);
});

// --- the first sync after the change ---------------------------------------------

function archiveLines(dataDir) {
  const dir = join(dataDir, "events");
  return readdirSync(dir).flatMap((file) => readFileSync(join(dir, file), "utf8").split("\n").filter(Boolean));
}

test("the first sync gives the events of a transcript already read their run and role, once, and others none", () => {
  const fixture = scratch();
  try {
    fixture.writeConfig({ sources: { junie: { enabled: false }, codex: { enabled: false },
      antigravity: { enabled: false } } });
    fixture.writeTranscript([{ type: "agent-setting", agentSetting: "planner" }, ccAssistant("r1")]);
    assert.equal(fixture.run("sync", "--no-ship").code, 0);
    // The state of a device that ran the agent before this unit: no run, no role, no migration mark, and an
    // event whose transcript is gone.
    const db = new DatabaseSync(join(fixture.dataDir, "state.sqlite"));
    const [row] = db.prepare("SELECT pk, payload FROM outbox").all();
    const old = JSON.parse(row.payload);
    delete old.run;
    delete old.role;
    db.prepare("UPDATE outbox SET payload = ? WHERE pk = ?").run(JSON.stringify(old), row.pk);
    const gone = { ...old, session_id: "gone", message_id: "g1" };
    db.prepare(
      "INSERT INTO outbox (pk, harness, device, day, ts, payload, synced, first_seen) VALUES (?,?,?,?,?,?,1,0)",
    ).run("claude-codegoneg1", "claude-code", "testdev", "2026-09-01", gone.ts, JSON.stringify(gone));
    db.prepare("DELETE FROM kv WHERE key = 'migration:0012-runs-and-reads'").run();
    db.close();

    assert.equal(fixture.run("sync", "--no-ship").code, 0);
    const byMessage = Object.fromEntries(readOutbox(fixture.dataDir).map((item) => [item.message_id, [item.run,
      item.role]]));
    assert.deepEqual(byMessage, { r1: ["sess1", "planner"], g1: [undefined, undefined] });
    const lineCount = archiveLines(fixture.dataDir).length;

    assert.equal(fixture.run("sync", "--no-ship").code, 0);
    assert.equal(archiveLines(fixture.dataDir).length, lineCount, "the one-time re-read runs once");
  } finally {
    fixture.cleanup();
  }
});

// --- the archive and the schema ------------------------------------------------

test("restore-archive and compact-archive keep the run and role of an event", () => {
  const dir = mkTmp();
  const store = new LocalStore({ dataDir: join(dir, "d") });
  store.record(event({ run: "r1", role: "implementer" }));
  store.close();
  rmSync(join(dir, "d", "state.sqlite"));
  const restored = new LocalStore({ dataDir: join(dir, "d") });
  assert.equal(restored.importArchive().restored, 1);
  restored.compactArchive();
  const [stored] = [...restored.allEvents()];
  assert.deepEqual([stored.run, stored.role], ["r1", "implementer"]);
  const [line] = archiveLines(join(dir, "d"));
  assert.deepEqual([JSON.parse(line).run, JSON.parse(line).role], ["r1", "implementer"]);
  restored.close();
});
