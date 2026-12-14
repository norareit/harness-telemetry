// event-homes.test.js: the home a usage event was read from (unit 0022, requirement 5).

import { test, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  agyGeneration, antigravityRoot, ccSession, ccTurn, codexRollout, codexSessionMeta, codexTurnContext,
  codexUsageRecord, inProcessArea, junieSession, ocData2, openCodeDb, responseLine,
} from "./helpers.js";

const area = inProcessArea();
after(area.cleanup);
beforeEach(() => area.wipe());

const { runSync } = await import("../src/sync.js");
const { LocalStore } = await import("../src/local-store.js");
const { recordEventHomes, HOMES_KEY } = await import("../src/event-homes.js");
const { loadConfig } = await import("../src/config.js");
const { loadConfiguredPricing } = await import("../src/pricing.js");
const { planRevaluation, applyRevaluation } = await import("../src/valuation.js");
const { eventKey } = await import("../src/record.js");
const { PostgresSink } = await import("../src/sink-postgres.js");

const sync = (options) => runSync({ noShip: true, ...options });
const flag = (units) => area.writeConfig({ features: { reads: true, units } });

const ocPath = (home) => join(home, ".local", "share", "opencode", "opencode.db");

// One event of each of the five harnesses in a home, with ids told apart by `tag`, and for OpenCode a remainder.
function fill(home, tag) {
  ccSession(home, [ccTurn(`req-${tag}`, { sessionId: `cc-${tag}` })], `cc-${tag}`);
  mkdirSync(dirname(ocPath(home)), { recursive: true });
  openCodeDb(ocPath(home), {
    v2: true,
    sessionsV2: [{ id: `ses_${tag}`, directory: "/p", tokens_input: 150, tokens_output: 10, tokens_reasoning: 5,
      tokens_cache_read: 1000, tokens_cache_write: 50 }],
    messagesV2: [{ id: `msg_${tag}`, session_id: `ses_${tag}`, time_created: 1, time_updated: 1, data: ocData2() }],
  });
  junieSession(join(home, ".junie", "sessions"), {
    id: `session-${tag}`, events: [responseLine()], index: { createdAt: 1795000000000, projectDir: "/p" },
  });
  codexRollout(join(home, ".codex", "sessions"), {
    name: `rollout-2026-12-07T13-53-49-${tag}.jsonl`,
    lines: [codexSessionMeta(), codexTurnContext(), codexUsageRecord({ session_id: `cx-${tag}`,
      thread_id: `cx-${tag}`, response_id: `resp-${tag}` })],
  });
  antigravityRoot(join(home, ".gemini", "antigravity-cli"), {
    conversations: [{ id: `conv-${tag}`, steps: [{ idx: 0, seconds: 1795000000 }],
      generations: [agyGeneration({ responseId: `gen-${tag}` })] }],
    summaries: [{ id: `conv-${tag}` }],
  });
}

const HARNESSES = ["antigravity", "claude-code", "codex", "junie", "opencode"];
const homesByHarness = () =>
  Object.fromEntries(HARNESSES.map((harness) =>
    [harness, [...new Set(area.events().filter((event) => event.harness === harness).map((event) => event.home))]
      .sort()]));

// The store as a version before this unit left it: no home in any payload, and the archive hash of such an event.
function forgetHomes() {
  const db = new DatabaseSync(join(area.dataDir, "state.sqlite"));
  db.exec("UPDATE outbox SET payload = json_remove(payload, '$.home'); DELETE FROM kv WHERE key LIKE 'units:%'");
  db.close();
  const store = new LocalStore();
  try {
    for (const event of store.allEvents()) {
      const hash = store.archive.sourceHash(event);
      assert.equal(store.db.prepare("UPDATE archived SET hash = ? WHERE pk = ?").run(hash, eventKey(event)).changes, 1);
    }
  } finally {
    store.close();
  }
}

// Every stored event as shipped, and shipping enabled. What the sink is sent from now on, by the method it was sent to.
function shipAsSent(context) {
  const db = new DatabaseSync(join(area.dataDir, "state.sqlite"));
  db.exec("UPDATE outbox SET synced = 1");
  db.close();
  const sent = {};
  for (const name of ["upsert", "upsertScenarios", "upsertReads", "upsertLabels", "upsertHomes", "close"]) {
    context.mock.method(PostgresSink.prototype, name, async (rows) => {
      if (rows) sent[name] = rows;
    });
  }
  area.writeConfig({ postgres: { dsn: "postgres://u:p@127.0.0.1:1/db" } });
  return sent;
}

for (const units of [true, false]) {
  test(`every source records the home of its events, with units ${units ? "enabled" : "disabled"}`, async () => {
    flag(units);
    fill(area.home, "own");
    fill(area.box, "box");
    await sync();
    const expected = [area.box, area.home].sort();
    assert.deepEqual(homesByHarness(), Object.fromEntries(HARNESSES.map((harness) => [harness, expected])));
    for (const event of area.events()) {
      const tag = `${event.session_id} ${event.message_id}`;
      if (/-own|_own/.test(tag)) assert.equal(event.home, area.home, tag);
      if (/-box|_box/.test(tag)) assert.equal(event.home, area.box, tag);
    }
    const remainders = area.events().filter((event) => event.message_id.startsWith("remainder:"));
    assert.deepEqual(remainders.map((event) => event.home).sort(), expected);
  });
}

test("a stored home is kept when another home presents the same ids", async () => {
  ccSession(area.home, [ccTurn("req-1")]);
  await sync();
  ccSession(area.box, [ccTurn("req-1", { timestamp: "2026-12-02T09:00:01Z" })]);
  await sync({ full: true });
  assert.deepEqual(area.events().map((event) => event.home), [area.home]);
});

test("events stored without a home get it at the first sync with units enabled, and nothing else changes",
  async () => {
    flag(false);
    fill(area.home, "own");
    fill(area.box, "box");
    await sync();
    forgetHomes();
    const before = area.events();
    assert.ok(before.every((event) => !event.home));
    // The same length, so that the cursor holds: only the pass reads the file again.
    ccSession(area.home, [ccTurn("req-own", { sessionId: "cc-own",
      message: { model: "claude-sonnet-5", content: [], usage: { input_tokens: 100, output_tokens: 99 } } })],
      "cc-own");

    flag(true);
    await sync();
    const afterwards = area.events();
    assert.deepEqual(afterwards.map(({ home, ...rest }) => rest), before.map(({ home, ...rest }) => rest));
    assert.ok(afterwards.every((event) => event.home === area.home || event.home === area.box));
    assert.ok(afterwards.some((event) => event.message_id === "remainder:ses_own" && event.home === area.home));
    assert.ok(area.archived("events").some((line) => line.home === area.home));
  });

test("an event whose transcript is gone stays without a home, and the pass is made once", async () => {
  const path = ccSession(area.home, [ccTurn("req-1")]);
  await sync();
  forgetHomes();
  unlinkSync(path);
  await sync();
  assert.deepEqual(area.events().map((event) => event.home ?? null), [null]);
  assert.equal(area.rows(`SELECT count(*) AS count FROM kv WHERE key = '${HOMES_KEY}'`)[0].count, 1);
});

test("a second sync does not make the pass again", async () => {
  ccSession(area.home, [ccTurn("req-1")]);
  await sync();
  forgetHomes();
  await sync();
  const db = new DatabaseSync(join(area.dataDir, "state.sqlite"));
  db.exec("UPDATE outbox SET payload = json_remove(payload, '$.home')");
  db.close();
  await sync();
  assert.deepEqual(area.events().map((event) => event.home ?? null), [null]);
});

test("a pass that fails does not set its key, so that the next sync makes it again", async () => {
  ccSession(area.home, [ccTurn("req-1")]);
  await sync();
  forgetHomes();
  const config = await loadConfig();
  const store = new LocalStore();
  try {
    const failing = mock.method(store, "recordHomes", () => {
      throw new Error("disk full");
    });
    await assert.rejects(recordEventHomes({ store, config }), /disk full/);
    assert.equal(store.getKV(HOMES_KEY), null);
    failing.mock.restore();
    await recordEventHomes({ store, config });
    assert.notEqual(store.getKV(HOMES_KEY), null);
  } finally {
    store.close();
  }
  assert.deepEqual(area.events().map((event) => event.home), [area.home]);
});

test("restore-archive brings the home back", async () => {
  ccSession(area.home, [ccTurn("req-1")]);
  await sync();
  for (const suffix of ["", "-wal", "-shm"]) rmSync(join(area.dataDir, `state.sqlite${suffix}`), { force: true });
  const store = new LocalStore();
  try {
    store.importArchive();
  } finally {
    store.close();
  }
  assert.deepEqual(area.events().map((event) => event.home), [area.home]);
});

test("a reprice of an event without a home appends no line to the archive", async () => {
  ccSession(area.home, [ccTurn("req-1")]);
  await sync();
  forgetHomes();
  const lines = area.archived("events").length;
  const config = await loadConfig();
  const pricing = await loadConfiguredPricing(config);
  const store = new LocalStore();
  try {
    config.sources["claude-code"].billing = "api";
    const { updates } = planRevaluation({ store, pricing, config });
    assert.equal(updates.length, 1);
    applyRevaluation({ store, updates });
  } finally {
    store.close();
  }
  assert.equal(area.archived("events").length, lines);
});

test("the home of a stored event is shipped alone, so that nothing Postgres holds of it is overwritten",
  async (context) => {
    ccSession(area.home, [ccTurn("req-1")]);
    await sync();
    forgetHomes();
    const sent = shipAsSent(context);
    const report = await runSync();
    assert.equal(report.shipError, null);
    assert.deepEqual(Object.keys(sent), ["upsertHomes"]);
    assert.deepEqual(sent.upsertHomes,
      [{ harness: "claude-code", device: "testdev", session_id: "sess1", message_id: "req-1", home: area.home }]);
    assert.equal(report.shippedHomes, 1);
    delete sent.upsertHomes;
    await runSync();
    assert.deepEqual(Object.keys(sent), []);
  });

test("a home newly recorded is archived, also over the hash of an earlier release", async () => {
  ccSession(area.home, [ccTurn("req-1")]);
  await sync();
  forgetHomes();
  const db = new DatabaseSync(join(area.dataDir, "state.sqlite"));
  db.exec("UPDATE archived SET hash = 'a-hash-of-the-whole-payload'");
  db.close();
  // As that release wrote them: a line with the home would bring it back whatever the sync appends.
  const events = join(area.dataDir, "events");
  for (const name of readdirSync(events)) {
    const lines = readFileSync(join(events, name), "utf8").trim().split("\n").map((line) => JSON.parse(line));
    writeFileSync(join(events, name), lines.map(({ home, ...rest }) => `${JSON.stringify(rest)}\n`).join(""));
  }
  await sync();
  for (const suffix of ["", "-wal", "-shm"]) rmSync(join(area.dataDir, `state.sqlite${suffix}`), { force: true });
  const store = new LocalStore();
  try {
    store.importArchive();
  } finally {
    store.close();
  }
  assert.deepEqual(area.events().map((event) => event.home), [area.home]);
});

test("an OpenCode remainder stored at zero gets its home too", async () => {
  const session = (tokens_input) => ({
    id: "ses_z", directory: "/p", tokens_input, tokens_output: 10, tokens_reasoning: 5, tokens_cache_read: 1000,
    tokens_cache_write: 50,
  });
  const messagesV2 = [{ id: "msg_z", session_id: "ses_z", time_created: 1, time_updated: 1, data: ocData2() }];
  const write = (tokens_input) => {
    mkdirSync(dirname(ocPath(area.home)), { recursive: true });
    rmSync(ocPath(area.home), { force: true });
    openCodeDb(ocPath(area.home), { v2: true, sessionsV2: [session(tokens_input)], messagesV2 });
  };
  write(150);
  await sync();
  write(100);
  await sync();
  const remainder = () => area.events().find((event) => event.message_id === "remainder:ses_z");
  assert.equal(remainder().input_tokens, 0);
  forgetHomes();
  await sync();
  assert.equal(remainder().home, area.home);
});

test("an event of the user's own is not given to a home that holds a copy of its transcript", async () => {
  ccSession(area.home, [ccTurn("req-1")]);
  await sync();
  forgetHomes();
  ccSession(area.box, [ccTurn("req-1")]);
  await sync();
  assert.deepEqual(area.events().map((event) => event.home), [area.home]);
});

test("a shipped message that is read again before the pass is not sent as a whole", async (context) => {
  mkdirSync(dirname(ocPath(area.home)), { recursive: true });
  openCodeDb(ocPath(area.home), {
    v2: true,
    sessionsV2: [{ id: "ses_b", directory: "/p", tokens_input: 100, tokens_output: 10, tokens_reasoning: 5,
      tokens_cache_read: 1000, tokens_cache_write: 50 }],
    messagesV2: [{ id: "msg_b", session_id: "ses_b", time_created: 1, time_updated: 1, data: ocData2() }],
  });
  await sync();
  forgetHomes();
  const sent = shipAsSent(context);
  const report = await runSync();
  assert.equal(report.recorded.unchanged, 1);
  assert.deepEqual(Object.keys(sent), ["upsertHomes"]);
});

test("recording a home leaves the other values of the archived line as they are", async () => {
  ccSession(area.home, [ccTurn("req-1")]);
  await sync();
  forgetHomes();
  const [archived] = area.archived("events");
  // As after a reprice, which changes the store and appends nothing.
  const db = new DatabaseSync(join(area.dataDir, "state.sqlite"));
  db.exec("UPDATE outbox SET payload = json_set(payload, '$.cost_usd', 7.5)");
  db.close();
  await sync();
  assert.deepEqual(area.archived("events").at(-1), { ...archived, home: area.home });
});

test("a home is shipped under the device of the stored event, also where its row was first stored under another",
  async (context) => {
    ccSession(area.home, [ccTurn("req-1")]);
    await sync();
    forgetHomes();
    // As a device renamed and read again leaves a store: the column of the first insert, the payload of the last read.
    const db = new DatabaseSync(join(area.dataDir, "state.sqlite"));
    db.exec("UPDATE outbox SET device = 'former-name'");
    db.close();
    const sent = shipAsSent(context);
    await runSync();
    assert.deepEqual(sent.upsertHomes.map((row) => row.device), ["testdev"]);
  });
