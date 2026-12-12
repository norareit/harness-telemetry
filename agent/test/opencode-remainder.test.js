// opencode-remainder.test.js: bug 0014. OpenCode 2 adds the usage of a session's title, compaction and generation
// requests to the session's rollup and to no message. The source records the rollup less the messages as one event per
// session, the remainder, and `doctor` compares the messages plus the remainder with the rollup. Nothing here touches
// a real home.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { LocalStore } from "../src/local-store.js";
import {
  extractOpenCode, readHomeDatabase, reconcile, remainderEvents, rolesOf, schemaOf,
} from "../src/sources/opencode.js";
import {
  emptySums, remainderMessageId, remainderOf, toRecord, withEvent,
} from "../src/sources/opencode-remainder.js";
import { event, ocData1, ocData2, openCodeDb, readOutbox, scratch } from "./helpers.js";

const TMP = [];
const mkTmp = () => {
  const dir = mkdtempSync(join(tmpdir(), "harness-usage-"));
  TMP.push(dir);
  return dir;
};
after(() => {
  for (const dir of TMP) rmSync(dir, { recursive: true, force: true });
});

const SONNET = { providerID: "anthropic", id: "claude-sonnet-5" };
const OPUS = { providerID: "anthropic", id: "claude-opus-5" };
const CREATED = 1795000000000;

const tokens = (input, output, reasoning = 0, read = 0, write = 0) => ({
  input, output, reasoning, cache: { read, write },
});
const rollup = (input, output, reasoning = 0, read = 0, write = 0) => ({
  tokens_input: input, tokens_output: output, tokens_reasoning: reasoning, tokens_cache_read: read,
  tokens_cache_write: write,
});
const session = (over = {}) => ({ id: "ses_t", directory: "/work", model: SONNET, time_created: CREATED, ...over });
const message = (id, counts, over = {}) => ({
  id, session_id: "ses_t", time_created: CREATED + 1, time_updated: CREATED + 1,
  data: ocData2({ model: SONNET, tokens: counts, ...over }),
});
// The example session of the bug: one message of 7,377 input and 15 output tokens against a rollup of 7,854 and 64.
const EXAMPLE = {
  v1: false, v2: true,
  sessionsV2: [session({ ...rollup(7854, 64) })],
  messagesV2: [message("msg_a", tokens(7377, 15))],
};
// A title's remainder in every counter: 448 input, 10 output, 2 reasoning, 473 cache read and 2 cache write.
const TITLED = {
  v1: false, v2: true,
  sessionsV2: [session({ parent_id: "ses_parent", ...rollup(548, 20, 7, 1473, 52) })],
  messagesV2: [message("msg_a", tokens(100, 10, 5, 1000, 50), { agent: "build" })],
};

const dbPath = (spec) => openCodeDb(join(mkTmp(), "opencode.db"), spec);
const config = (path, homes = []) => ({ sources: { opencode: { db: path } }, homes });
const storeIn = () => new LocalStore({ dataDir: mkTmp() });
async function collect(generator) {
  const out = [];
  for await (const item of generator) out.push(item);
  return out;
}
const remaindersOf = (events) => events.filter((item) => item.message_id.startsWith("remainder:"));
const countersOf = (item) => [item.input_tokens, item.output_tokens, item.reasoning_tokens,
  item.cache_read_tokens, item.cache_write_5m_tokens, item.cache_write_1h_tokens];
const edit = (path, sql, ...params) => {
  const db = new DatabaseSync(path);
  try {
    db.prepare(sql).run(...params);
  } finally {
    db.close();
  }
};

// --- the pure part -------------------------------------------------------------------------------------------------

test("remainderOf: the rollup less the sums, null where the sums exceed it in any counter", () => {
  const sums = { ...emptySums(), input_tokens: 100, output_tokens: 10 };
  assert.deepEqual(remainderOf(rollup(548, 10), sums), {
    input_tokens: 448, output_tokens: 0, reasoning_tokens: 0, cache_read_tokens: 0, cache_write_5m_tokens: 0,
    cache_write_1h_tokens: 0,
  });
  assert.deepEqual(countersOf(remainderOf(rollup(100, 10), sums)), [0, 0, 0, 0, 0, 0]);
  // Above in one counter and below in another is not a remainder.
  assert.equal(remainderOf(rollup(548, 9), sums), null);
  assert.equal(remainderOf(rollup(99, 99), sums), null);
});

test("emptySums and withEvent sum the token fields of events into a new object", () => {
  const empty = emptySums();
  const sums = withEvent(empty, event({ input_tokens: 1, output_tokens: 2, reasoning_tokens: 3, cache_read_tokens: 4,
    cache_write_5m_tokens: 5 }));
  const more = withEvent(sums, event({ input_tokens: 10 }));
  assert.deepEqual(countersOf(more), [11, 2, 3, 4, 5, 0]);
  assert.deepEqual(countersOf(sums), [1, 2, 3, 4, 5, 0]);
  assert.deepEqual(countersOf(empty), [0, 0, 0, 0, 0, 0]);
});

test("remainderMessageId: derived from the session alone, and no message id of OpenCode can equal it", () => {
  assert.equal(remainderMessageId("ses_t"), "remainder:ses_t");
  assert.equal(remainderMessageId("ses_t"), remainderMessageId("ses_t"));
  assert.notEqual(remainderMessageId("ses_t"), remainderMessageId("ses_u"));
  assert.ok(!remainderMessageId("ses_t").startsWith("msg_"));
});

test("toRecord: a new remainder with tokens, a changed one, and none where nothing differs from what is stored", () => {
  const computed = event({ harness: "opencode", input_tokens: 448, provider: "anthropic", model: "claude-sonnet-5" });
  const stored = (over = {}) => ({ ...computed, ...over });
  assert.equal(toRecord(computed, null), true);
  assert.equal(toRecord(event({ harness: "opencode" }), null), false);
  assert.equal(toRecord(computed, stored()), false);
  assert.equal(toRecord(computed, stored({ input_tokens: 400 })), true);
  assert.equal(toRecord(computed, stored({ model: "claude-opus-5" })), true);
  assert.equal(toRecord(computed, stored({ provider: "openai" })), true);
  // A stored remainder that is now zero in every counter is recorded, down to zero.
  assert.equal(toRecord(event({ harness: "opencode", provider: "anthropic", model: "claude-sonnet-5" }), stored()),
    true);
});

// --- the extractor -------------------------------------------------------------------------------------------------

test("a session with a title: one remainder event with the session's fields, and a second read gives an equal one",
  async () => {
    const path = dbPath(TITLED);
    const events = await collect(extractOpenCode({ store: storeIn(), config: config(path) }));
    const [found, ...others] = remaindersOf(events);
    assert.equal(others.length, 0);
    assert.equal(found.message_id, "remainder:ses_t");
    assert.equal(found.session_id, "ses_t");
    assert.equal(found.run, "ses_t");
    assert.equal(found.role, "build");
    assert.equal(found.project, "/work");
    assert.equal(found.is_sidechain, true);
    assert.equal(found.agent, null);
    assert.equal(found.git_branch, null);
    assert.equal(found.ts, CREATED);
    assert.deepEqual([found.provider, found.model], ["anthropic", "claude-sonnet-5"]);
    assert.deepEqual(countersOf(found), [448, 10, 2, 473, 2, 0]);
    // The message is recorded as before.
    assert.deepEqual(events.filter((item) => item.message_id === "msg_a").map(countersOf),
      [[100, 10, 5, 1000, 50, 0]]);

    const again = remaindersOf(await collect(extractOpenCode({ store: storeIn(), config: config(path) })));
    assert.deepEqual(again, [found]);
    const { v2 } = reconcile(path);
    assert.deepEqual([v2.total, v2.ok, v2.remainders], [1, 1, 1]);
  });

test("a session whose rollup equals its messages, and one whose messages exceed it, have no remainder event",
  async () => {
    const path = dbPath({
      v1: false, v2: true,
      sessionsV2: [session({ id: "ses_equal", ...rollup(100, 10) }), session({ id: "ses_over", ...rollup(99, 10) })],
      messagesV2: [
        { ...message("msg_e", tokens(100, 10)), session_id: "ses_equal" },
        { ...message("msg_o", tokens(100, 10)), session_id: "ses_over" },
      ],
    });
    const events = await collect(extractOpenCode({ store: storeIn(), config: config(path) }));
    assert.deepEqual(remaindersOf(events), []);
    assert.equal(events.length, 2);
    assert.deepEqual(reconcile(path).v2.mismatches.map((mismatch) => mismatch.session), ["ses_over"]);
  });

test("a session's model is the session's, else the latest assistant message that names one, else none", async () => {
  const messages = [
    { ...message("msg_1", tokens(1, 1)), time_created: CREATED + 1 },
    { ...message("msg_2", tokens(1, 1), { model: OPUS }), time_created: CREATED + 2 },
    { ...message("msg_3", tokens(1, 1), { model: {} }), time_created: CREATED + 3 },
  ];
  const run = async (sessionOver, rows = messages) => {
    const path = dbPath({
      v1: false, v2: true, sessionsV2: [session({ ...rollup(10, 10), ...sessionOver })], messagesV2: rows,
    });
    const [found] = remaindersOf(await collect(extractOpenCode({ store: storeIn(), config: config(path) })));
    return [found.provider, found.model];
  };
  assert.deepEqual(await run({}), ["anthropic", "claude-sonnet-5"]);
  assert.deepEqual(await run({ model: null }), ["anthropic", "claude-opus-5"]);
  assert.deepEqual(await run({ model: "not json" }), ["anthropic", "claude-opus-5"]);
  assert.deepEqual(await run({ model: JSON.stringify(7) }), ["anthropic", "claude-opus-5"]);
  assert.deepEqual(await run({ model: null }, [messages[2]]), [null, null]);
});

test("a converted session whose 2.x rollup exceeds its 1.x messages gains a remainder", async () => {
  const path = dbPath({
    v1: true, v2: true,
    sessions: [{ id: "ses_c", directory: "/work", ...rollup(100, 10, 5, 1000, 50) }],
    sessionsV2: [session({ id: "ses_c", ...rollup(148, 10, 5, 1000, 50) })],
    messages: [{ id: "msg_c", session_id: "ses_c", time_created: 1, time_updated: 1, data: ocData1() }],
    messagesV2: [{ ...message("msg_c", tokens(0, 0)), session_id: "ses_c" }],
  });
  const events = await collect(extractOpenCode({ store: storeIn(), config: config(path) }));
  assert.deepEqual(events.map((item) => item.message_id).sort(), ["msg_c", "remainder:ses_c"]);
  assert.deepEqual(countersOf(remaindersOf(events)[0]), [48, 0, 0, 0, 0, 0]);
  assert.deepEqual(countersOf(events.find((item) => item.message_id === "msg_c")), [100, 10, 5, 1000, 50, 0]);
  const { v1, v2 } = reconcile(path);
  assert.deepEqual([v1.ok, v1.total, v2.ok, v2.total, v2.remainders], [1, 1, 1, 1, 1]);
});

// --- the home of a device ------------------------------------------------------------------------------------------

function homeDb(spec) {
  const home = mkTmp();
  mkdirSync(join(home, ".local", "share", "opencode"), { recursive: true });
  const path = openCodeDb(join(home, ".local", "share", "opencode", "opencode.db"), spec);
  return { home, path };
}

test("a home: a row that cannot be read is left out, and a remainder outside 2000 to 2100 is not kept", async () => {
  const good = (id, over = {}) => session({ id, ...rollup(10, 10), ...over });
  const { home, path } = homeDb({
    v1: false, v2: true,
    sessionsV2: [
      good("ses_good"), good("ses_text"), good("ses_big"), good("ses_time_text"), good("ses_time_real"),
      good("ses_zero", { time_created: 0 }), good("ses_future", { time_created: Date.UTC(2101, 0, 1) }),
      good("ses_number_model", { model: 5 }),
    ],
    messagesV2: [{
      ...message("msg_n", tokens(1, 1), { model: OPUS }), session_id: "ses_number_model",
    }],
  });
  edit(path, "UPDATE session_v2 SET tokens_input = 'many' WHERE id = 'ses_text'");
  edit(path, "UPDATE session_v2 SET tokens_output = 9007199254740993 WHERE id = 'ses_big'");
  edit(path, "UPDATE session_v2 SET time_created = 'yesterday' WHERE id = 'ses_time_text'");
  edit(path, "UPDATE session_v2 SET time_created = 1.5 WHERE id = 'ses_time_real'");

  // The check counts the four rows that cannot be read. The sessions whose remainder a home does not keep reconcile.
  const { v2 } = reconcile(path);
  assert.deepEqual([v2.total, v2.ok], [8, 4]);
  assert.deepEqual(v2.mismatches.map((mismatch) => mismatch.session).sort(),
    ["ses_big", "ses_text", "ses_time_real", "ses_time_text"]);

  const read = readHomeDatabase(path);
  assert.deepEqual(read.remainders.map((item) => item.session_id).sort(), ["ses_good", "ses_number_model"]);
  assert.equal(read.remainders.find((item) => item.session_id === "ses_number_model").model, "claude-opus-5");

  const events = await collect(extractOpenCode({ store: storeIn(), config: config(join(mkTmp(), "none.db"),
    [{ home, project: "/p/x" }]) }));
  assert.deepEqual(remaindersOf(events).map((item) => [item.session_id, item.project]).sort(),
    [["ses_good", "/p/x"], ["ses_number_model", "/p/x"]]);
});

// --- one state of the database -------------------------------------------------------------------------------------

test("the messages and the rollup of a remainder come from one state of the database", () => {
  const path = dbPath(TITLED);
  const writer = new DatabaseSync(path);
  writer.exec("PRAGMA journal_mode = WAL");
  const reader = new DatabaseSync(path, { readOnly: true });
  try {
    const schema = schemaOf(reader);
    const roles = rolesOf(reader, schema);
    // After the first query of the read, another connection commits a message and the matching rise of the rollup.
    const prepare = reader.prepare.bind(reader);
    let written = false;
    const write = () => {
      if (written) return;
      written = true;
      writer.prepare("INSERT INTO session_message VALUES (?,?,?,?,?,?,?)").run(
        "msg_b", "ses_t", "assistant", 99, CREATED + 2, CREATED + 2, JSON.stringify(ocData2({ model: SONNET,
          tokens: tokens(10, 10) })));
      writer.exec("UPDATE session_v2 SET tokens_input = tokens_input + 10, tokens_output = tokens_output + 10");
    };
    reader.prepare = (sql) => {
      const statement = prepare(sql);
      return {
        all: (...params) => {
          const rows = statement.all(...params);
          write();
          return rows;
        },
        get: (...params) => {
          const row = statement.get(...params);
          write();
          return row;
        },
      };
    };
    const [found] = remainderEvents(reader, schema, roles, {});
    assert.equal(written, true);
    assert.deepEqual(countersOf(found), [448, 10, 2, 473, 2, 0]);
  } finally {
    reader.close();
    writer.close();
  }
});

// --- the sync, through the command ---------------------------------------------------------------------------------

const OTHER_SOURCES_OFF = {
  "claude-code": { enabled: false }, junie: { enabled: false }, codex: { enabled: false },
  antigravity: { enabled: false },
};

function sandbox(context, spec, { billing = "api" } = {}) {
  const work = scratch();
  context.after(() => work.cleanup());
  const path = openCodeDb(join(work.dir, "opencode.db"), spec);
  work.writeConfig({ sources: { ...OTHER_SOURCES_OFF, opencode: { enabled: true, db: path, billing } } });
  const sync = (...flags) => {
    const result = work.run("sync", "--no-ship", ...flags);
    assert.equal(result.code, 0, result.stderr);
    const [, added, changed] = /recorded new=(\d+) changed=(\d+)/.exec(result.stdout);
    return { added: Number(added), changed: Number(changed), stdout: result.stdout };
  };
  const remainders = () => remaindersOf(readOutbox(work.dataDir));
  const archived = () => {
    const dir = join(work.dataDir, "events");
    return readdirSync(dir).flatMap((name) => readFileSync(join(dir, name), "utf8").split("\n").filter(Boolean))
      .filter((line) => line.includes('"remainder:'));
  };
  const reconciles = () => work.run("doctor", "--only", "opencode reconciliation");
  return { work, path, sync, remainders, archived, reconciles };
}


test("regression: a rollup above its messages is recorded as a remainder, and doctor's check passes", (context) => {
  const box = sandbox(context, EXAMPLE);
  box.sync();
  const [found] = box.remainders();
  assert.equal(found.message_id, "remainder:ses_t");
  assert.deepEqual(countersOf(found), [477, 49, 0, 0, 0, 0]);
  const check = box.reconciles();
  assert.equal(check.code, 0, check.stdout + check.stderr);
  assert.match(check.stdout, /2\.x: 1\/1 sessions reconcile/);
});

test("a remainder that grows is recorded as changed and priced again, and one that is unchanged is not", (context) => {
  const box = sandbox(context, EXAMPLE);
  box.sync();
  const [first] = box.remainders();
  const quiet = box.sync();
  assert.deepEqual([quiet.added, quiet.changed], [0, 0]);
  edit(box.path, "UPDATE session_v2 SET tokens_input = tokens_input + 100");
  const grown = box.sync();
  assert.equal(grown.changed, 1);
  const [second] = box.remainders();
  assert.equal(second.input_tokens, 577);
  assert.notEqual(second.cost_usd, first.cost_usd);
  assert.equal(box.reconciles().code, 0);
});

test("a stored remainder whose messages grow to equal the rollup is changed to zero and kept", (context) => {
  const box = sandbox(context, EXAMPLE);
  box.sync();
  assert.equal(box.remainders().length, 1);
  // The messages grow to equal the rollup.
  edit(box.path, "UPDATE session_message SET data = ?", JSON.stringify(ocData2({ model: SONNET,
    tokens: tokens(7854, 64) })));
  // The message and the remainder are both changed.
  assert.equal(box.sync().changed, 2);
  assert.deepEqual(countersOf(box.remainders()[0]), [0, 0, 0, 0, 0, 0]);
  assert.equal(box.remainders()[0].cost_usd, 0);
  assert.equal(box.reconciles().code, 0);
});

test("a stored remainder whose session's messages come to exceed its rollup is changed to zero and kept", (context) => {
  const box = sandbox(context, EXAMPLE);
  box.sync();
  edit(box.path, "UPDATE session_message SET data = ?", JSON.stringify(ocData2({ model: SONNET,
    tokens: tokens(8000, 64) })));
  assert.equal(box.sync().changed, 2);
  assert.equal(box.remainders().length, 1);
  assert.deepEqual(countersOf(box.remainders()[0]), [0, 0, 0, 0, 0, 0]);
  assert.equal(box.reconciles().code, 1);
});

test("a session with no remainder, and one whose messages exceed its rollup, record no remainder", (context) => {
  const box = sandbox(context, {
    v1: false, v2: true,
    sessionsV2: [session({ id: "ses_equal", ...rollup(10, 1) }), session({ id: "ses_over", ...rollup(9, 1) })],
    messagesV2: [
      { ...message("msg_e", tokens(10, 1)), session_id: "ses_equal" },
      { ...message("msg_o", tokens(10, 1)), session_id: "ses_over" },
    ],
  });
  box.sync();
  assert.deepEqual(box.remainders(), []);
  // The session whose messages exceed its rollup fails the check, and names it.
  const check = box.reconciles();
  assert.equal(check.code, 1);
  assert.match(check.stdout, /1\/2 sessions reconcile.*"ses_over"/);
});

test("a session whose model changes, tokens the same, is changed to the new model and priced again", (context) => {
  const box = sandbox(context, EXAMPLE);
  box.sync();
  const [before] = box.remainders();
  edit(box.path, "UPDATE session_v2 SET model = ?", JSON.stringify(OPUS));
  assert.equal(box.sync().changed, 1);
  const [after] = box.remainders();
  assert.equal(after.model, "claude-opus-5");
  assert.notEqual(after.cost_usd, before.cost_usd);
  assert.deepEqual(countersOf(after), countersOf(before));
  assert.equal(box.reconciles().code, 0);
});

test("messages and a rollup that grow by the same tokens leave the remainder as stored", (context) => {
  const box = sandbox(context, EXAMPLE);
  box.sync();
  const [before] = box.remainders();
  const archivedBefore = box.archived().length;
  edit(box.path, "UPDATE session_v2 SET tokens_input = tokens_input + 50, tokens_output = tokens_output + 5");
  const db = new DatabaseSync(box.path);
  db.prepare("INSERT INTO session_message VALUES (?,?,?,?,?,?,?)").run("msg_b", "ses_t", "assistant", 50,
    CREATED + 9, CREATED + 9, JSON.stringify(ocData2({ model: SONNET, tokens: tokens(50, 5) })));
  db.close();
  const run = box.sync();
  assert.deepEqual([run.added, run.changed], [1, 0]);
  assert.deepEqual(box.remainders(), [before]);
  assert.equal(box.archived().length, archivedBefore);
  assert.equal(box.reconciles().code, 0);
});

test("a rollup raised with no message updated is recorded by the next ordinary sync", (context) => {
  const box = sandbox(context, EXAMPLE);
  box.sync();
  edit(box.path, "UPDATE session_v2 SET tokens_cache_read = 300");
  assert.equal(box.sync().changed, 1);
  assert.equal(box.remainders()[0].cache_read_tokens, 300);
  assert.equal(box.reconciles().code, 0);
});

test("a session with no model is recorded with a null provider and model, and reported as unpriced", (context) => {
  const box = sandbox(context, {
    ...EXAMPLE,
    sessionsV2: [session({ model: null, ...rollup(7854, 64) })],
    messagesV2: [message("msg_a", tokens(7377, 15), { model: {} })],
  });
  const run = box.sync();
  const [found] = box.remainders();
  assert.deepEqual([found.provider, found.model], [null, null]);
  assert.deepEqual(countersOf(found), [477, 49, 0, 0, 0, 0]);
  assert.match(run.stdout, /unpriced models: null\/null/);
  assert.equal(box.reconciles().code, 0);
});

// --- doctor --------------------------------------------------------------------------------------------------------

test("reconcile: the messages plus the remainder against the rollup, with the sessions that have a remainder", () => {
  const path = dbPath({
    ...TITLED,
    sessionsV2: [
      ...TITLED.sessionsV2, session({ id: "ses_equal", ...rollup(10, 1) }),
      session({ id: "ses_over", ...rollup(9, 1) }),
      session({ id: "ses_unreadable", ...rollup(0, 0) }),
    ],
    messagesV2: [
      ...TITLED.messagesV2,
      { ...message("msg_e", tokens(10, 1)), session_id: "ses_equal" },
      { ...message("msg_o", tokens(10, 1)), session_id: "ses_over" },
    ],
  });
  edit(path, "UPDATE session_v2 SET tokens_input = 'many' WHERE id = 'ses_unreadable'");
  const { v1, v2 } = reconcile(path);
  assert.equal(v1, null);
  assert.deepEqual([v2.total, v2.ok], [4, 2]);
  assert.equal(v2.remainders, 1);
  assert.deepEqual(v2.remainderTokens, { input: 448, output: 10, reasoning: 2, cache_read: 473, cache_write: 2 });
  assert.deepEqual(v2.mismatches.map((mismatch) => mismatch.session).sort(), ["ses_over", "ses_unreadable"]);
  const over = v2.mismatches.find((mismatch) => mismatch.session === "ses_over");
  assert.deepEqual([over.got.input, over.want.input], [10, 9]);
  assert.equal(v2.mismatches.find((mismatch) => mismatch.session === "ses_unreadable").unreadable, true);
});

test("reconcile: the 1.x part counts a message as extraction stores it", () => {
  const path = dbPath({
    sessions: [{ id: "ses_a", ...rollup(5, 0) }],
    messages: [
      { id: "m1", session_id: "ses_a", time_created: 1, time_updated: 1, data: ocData1({ tokens: { input: "5" } }) },
      { id: "m2", session_id: "ses_a", time_created: 2, time_updated: 2, data: ocData1({ tokens: true }) },
    ],
  });
  const { v1 } = reconcile(path);
  assert.deepEqual([v1.total, v1.ok], [1, 1]);
});

// --- doctor's count for an extra home (bug 0020) -------------------------------------------------------------------

// A listed home holding `spec`, synced into an empty store and then checked: the events the sync stored, and the
// number of OpenCode events "extra homes" gives. The device has no database of its own.
function homeCounts(context, spec) {
  const work = scratch();
  context.after(() => work.cleanup());
  const home = join(work.dir, "home");
  mkdirSync(join(home, ".local", "share", "opencode"), { recursive: true });
  openCodeDb(join(home, ".local", "share", "opencode", "opencode.db"), spec);
  work.writeConfig({
    sources: { ...OTHER_SOURCES_OFF, opencode: { enabled: true, db: join(work.dir, "none.db") } },
    homes: [{ home, project: "/p/x" }],
  });
  const sync = work.run("sync", "--no-ship");
  assert.equal(sync.code, 0, sync.stderr);
  const stored = readOutbox(work.dataDir).length;
  const check = work.run("doctor", "--only", "extra homes");
  assert.equal(check.code, 0, check.stdout + check.stderr);
  const [, counted] = /(\d+) opencode events/.exec(check.stdout);
  return { stored, counted: Number(counted) };
}

test("regression: extra homes counts a remainder beside messages", (context) => {
  const counts = homeCounts(context, {
    v1: false, v2: true,
    sessionsV2: [session({ id: "ses_equal", ...rollup(10, 1) }), session({ id: "ses_more", ...rollup(20, 2) })],
    messagesV2: [
      { ...message("msg_e", tokens(10, 1)), session_id: "ses_equal" },
      { ...message("msg_m", tokens(10, 1)), session_id: "ses_more" },
    ],
  });
  assert.deepEqual(counts, { stored: 3, counted: 3 });
});

test("regression: extra homes counts a remainder that is a home's only event", (context) => {
  const counts = homeCounts(context, { v1: false, v2: true, sessionsV2: [session({ ...rollup(10, 1) })] });
  assert.deepEqual(counts, { stored: 1, counted: 1 });
});

test("extra homes adds nothing for a session whose messages equal or exceed its rollup", (context) => {
  const counts = homeCounts(context, {
    v1: false, v2: true,
    sessionsV2: [session({ id: "ses_equal", ...rollup(10, 1) }), session({ id: "ses_over", ...rollup(9, 1) })],
    messagesV2: [
      { ...message("msg_e", tokens(10, 1)), session_id: "ses_equal" },
      { ...message("msg_o", tokens(10, 1)), session_id: "ses_over" },
    ],
  });
  assert.deepEqual(counts, { stored: 2, counted: 2 });
});
