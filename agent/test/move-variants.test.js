// move-variants.test.js: the move of a project's variant usage to a project of its own (unit 0032), the command as a
// process of its own, on the local store a sync filled and on a throwaway Postgres.

import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { ccReadCall, ccReadResult, ccSession, event, inProcessArea, traceLine, writeTrace } from "./helpers.js";
import { throwawayPostgres } from "./postgres.js";
import { assertSumsEqualJoin } from "./reference.js";

const area = inProcessArea();
const postgres = throwawayPostgres();
after(async () => {
  await postgres.stop();
  area.cleanup();
});

const { runSync } = await import("../src/sync.js");
const { runDoctor } = await import("../src/doctor.js");
const { LocalStore } = await import("../src/local-store.js");
const { PostgresSink } = await import("../src/sink-postgres.js");
const { variantUsage } = await import("../scripts/lib/variant-usage.mjs");
const { moveOnServer } = await import("../scripts/lib/move-on-server.mjs");

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "move-variants.mjs");
const SOURCE = "/x/app";
const TARGET = "/x/app-variants";
const OTHER = "/x/other";
const VARIANTS = join(area.root, "variants");
const VARIANT_HOME = join(VARIANTS, "opus-1");

const configure = (over = {}) => area.writeConfig({
  homes: [{ home: `${VARIANTS}/*`, project: SOURCE }, { home: area.box, project: SOURCE }],
  scenarios: ["anthropic/claude-opus-5"],
  ...over,
});

beforeEach(() => {
  area.wipe();
  rmSync(VARIANTS, { recursive: true, force: true });
  mkdirSync(VARIANT_HOME, { recursive: true });
  configure();
});

// One response of a session, with a read and its result.
const turn = (session, { call = `c-${session}`, cwd = SOURCE, time = "2026-12-02T09:00:00Z" } = {}) => {
  const over = { sessionId: session, cwd, timestamp: time };
  return [ccReadCall(call, { file_path: `${cwd}/a.md` }, over), ccReadResult(call, {}, over)];
};

const line = (session, variant, role, over = {}) =>
  traceLine({ session, variant, role, project: SOURCE, ...over });

// The homes and what their traces hold. `v1` lies in a variant home, `b1` has a label that names a variant, and `b2`
// beside it, the own home's `o1` and `o2` of another project do not move.
const TRACES = () => new Map([
  [VARIANT_HOME, [line("v1", null, "implementer")]],
  [area.box, [
    line("b1", "opus", "implementer"),
    line("b1", null, "reviewer", { time: "2026-12-02T11:00:00Z" }),
    line("b2", null, "planner"),
  ]],
  [area.home, [line("o1", "opus", "specifier"), line("o2", "opus", "specifier", { project: OTHER })]],
]);

function fill() {
  ccSession(VARIANT_HOME, turn("v1"), "v1");
  ccSession(area.box, turn("b1"), "b1");
  ccSession(area.box, turn("b2"), "b2");
  ccSession(area.home, turn("o1"), "o1");
  ccSession(area.home, turn("o2", { cwd: OTHER }), "o2");
  for (const [home, lines] of TRACES()) writeTrace(home, lines);
}

const MOVED_SESSIONS = ["b1", "v1"];
const MOVED_EVENTS = ["req-c-b1", "req-c-v1"];
const MOVED_ROLES = [["b1", "reviewer"], ["b1", "implementer"], ["v1", "implementer"]];

function command(...args) {
  const child = spawn(process.execPath, ["--no-warnings", SCRIPT, ...args], { env: process.env });
  const output = { stdout: "", stderr: "" };
  for (const stream of ["stdout", "stderr"]) {
    child[stream].setEncoding("utf8").on("data", (chunk) => { output[stream] += chunk; });
  }
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, ...output }));
  });
}

const move = (...args) => command("--from", SOURCE, "--to", TARGET, ...args);

async function applied(...args) {
  const result = await move("--apply", ...args);
  assert.equal(result.code, 0, result.stderr);
  return result;
}

// The figures of the total line: events, sessions, labels, reads.
const totals = (stdout) => stdout.match(/^ *(\d+) +(\d+) +(\d+) +(\d+) +\S+ +total$/m)?.slice(1, 5).map(Number);

const TABLES = ["outbox", "outbox_read", "outbox_label", "outbox_label_line", "outbox_home", "outbox_scenario",
  "archived", "archived_read", "cc_cursor", "kv"];
const DIRECTORIES = ["events", "reads", "labels"];

function files() {
  const found = {};
  for (const directory of DIRECTORIES) {
    const root = join(area.dataDir, directory);
    for (const name of existsSync(root) ? readdirSync(root).sort() : []) {
      found[`${directory}/${name}`] = readFileSync(join(root, name), "utf8");
    }
  }
  return found;
}

const snapshot = () => ({
  tables: Object.fromEntries(TABLES.map((name) => [name, area.rows(`SELECT * FROM ${name} ORDER BY rowid`)])),
  files: files(),
});

// Every file of the data directory with its bytes, read without opening the store, which would itself create files.
const contents = () => Object.fromEntries(readdirSync(area.dataDir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name))
  .sort()
  .map((path) => [path, readFileSync(path, "latin1")]));

const stored = () => ({
  events: area.events(),
  reads: area.rows("SELECT payload FROM outbox_read ORDER BY pk").map((row) => JSON.parse(row.payload)),
  labels: area.labels(),
});

const moves = (record) => record.project === SOURCE && MOVED_SESSIONS.includes(record.session_id);
const refiled = (record) => (moves(record) ? { ...record, project: TARGET } : record);
const byContent = (records) => records.map((record) => JSON.stringify(record)).sort();

const sum = (records, field) => records.reduce((total, record) => total + record[field], 0);
const SUMMED = ["cost_usd", "input_tokens", "output_tokens", "reasoning_tokens", "cache_read_tokens",
  "cache_write_5m_tokens", "cache_write_1h_tokens"];

test("without --apply nothing is written, and the figures are those that --apply then prints", async () => {
  const db = await postgres.database();
  configure({ postgres: { dsn: db.dsn } });
  fill();
  await runSync();
  const before = contents();
  const server = await serverRows(db);

  const dry = await move("--data-dir", area.dataDir);
  assert.equal(dry.code, 0, dry.stderr);
  assert.match(dry.stdout, /dry run: nothing written/);
  assert.deepEqual(totals(dry.stdout), [2, 2, 3, 2], dry.stdout);
  assert.ok(dry.stdout.includes(VARIANT_HOME) && dry.stdout.includes(area.box), dry.stdout);
  assert.deepEqual(contents(), before);
  assert.deepEqual(await serverRows(db), server);

  const real = await applied("--data-dir", area.dataDir);
  const figures = (stdout) => stdout.trimEnd().split("\n").slice(0, -1);
  assert.deepEqual(figures(real.stdout), figures(dry.stdout));
});

test("with --apply the project of the variant usage is the one difference in the store", async () => {
  const db = await postgres.database();
  configure({ postgres: { dsn: db.dsn } });
  fill();
  await runSync();
  const before = stored();

  await applied();

  const now = stored();
  for (const kind of ["events", "reads", "labels"]) {
    assert.deepEqual(byContent(now[kind]), byContent(before[kind].map(refiled)), kind);
    assert.ok(now[kind].some((record) => record.project === TARGET), kind);
    assert.ok(now[kind].some((record) => record.project === SOURCE), kind);
    assert.equal(now[kind].length, before[kind].length, kind);
  }
  for (const field of SUMMED) assert.equal(sum(now.events, field), sum(before.events, field), field);
});

test("a target with `~` is stored expanded, and one that is no path as it is", async () => {
  for (const [given, kept] of [["~/x-variants", join(area.home, "x-variants")], ["app-variants", "app-variants"]]) {
    // A server of its own, since the move ships what it moves: the next round's rows would be there already.
    const db = await postgres.database();
    area.wipe();
    configure({ postgres: { dsn: db.dsn } });
    fill();
    await runSync({ noShip: true });
    const result = await command("--from", SOURCE, "--to", given, "--apply");
    assert.equal(result.code, 0, result.stderr);
    const moved = area.events().filter((record) => MOVED_EVENTS.includes(record.message_id));
    assert.deepEqual(moved.map((record) => record.project), [kept, kept]);
  }
});

// A line of an older form, before the home was recorded, ahead of the line of that event.
function addSupersededLine(message) {
  const directory = join(area.dataDir, "events");
  for (const name of readdirSync(directory)) {
    const path = join(directory, name);
    const lines = readFileSync(path, "utf8").split("\n");
    const at = lines.findIndex((text) => text.includes(`"message_id":"${message}"`));
    if (at === -1) continue;
    const { home, ...older } = JSON.parse(lines[at]);
    lines.splice(at, 0, JSON.stringify(older));
    writeFileSync(path, lines.join("\n"));
    return;
  }
  assert.fail(`no line of ${message}`);
}

const lineCounts = () => Object.fromEntries(
  Object.entries(files()).map(([name, text]) => [name, text.split("\n").filter(Boolean).length]));

test("a sync, a backfill and a restore of the archive after the move leave it under the target", async () => {
  const db = await postgres.database();
  configure({ postgres: { dsn: db.dsn } });
  fill();
  await runSync();
  addSupersededLine("req-c-v1");
  const before = stored();
  await applied();
  const written = lineCounts();
  const expected = (kind) => byContent(before[kind].map(refiled));

  const report = await runSync({ noShip: true });
  assert.equal(report.labels.new, 0);
  assert.deepEqual(lineCounts(), written);
  await runSync({ full: true, noShip: true });
  assert.deepEqual(lineCounts(), written);
  for (const kind of ["reads", "labels"]) assert.deepEqual(byContent(stored()[kind]), expected(kind), kind);
  const eventProjects = (records) => records.map((record) => [record.message_id, record.project]);
  const moved = eventProjects(before.events.map(refiled));
  assert.deepEqual(eventProjects(stored().events), moved);

  for (const suffix of ["", "-wal", "-shm"]) rmSync(join(area.dataDir, `state.sqlite${suffix}`), { force: true });
  const restored = new LocalStore({ dataDir: area.dataDir });
  restored.importArchive();
  restored.close();
  const found = stored();
  assert.deepEqual(eventProjects(found.events), moved);
  for (const kind of ["reads", "labels"]) assert.deepEqual(byContent(found[kind]), expected(kind), kind);
});

const serverRows = async (db) => ({
  events: await db.query("SELECT * FROM usage_event ORDER BY harness, session_id, message_id"),
  reads: await db.query("SELECT * FROM usage_read ORDER BY harness, session_id, call_id"),
  labels: await db.query("SELECT * FROM usage_label ORDER BY label_key"),
  scenarios: await db.query("SELECT * FROM usage_scenario ORDER BY harness, session_id, message_id, scenario"),
  sums: await db.query("SELECT * FROM usage_scenario_hour ORDER BY 1, 2, 3, 4, 5, 6, 7, 8"),
});

// What another device stored, under the source and under a third project.
async function storeElsewhere(db) {
  const far = { device: "other", session_id: "far", home: "/far/variants/a" };
  await db.load({
    events: [SOURCE, OTHER].map((project) =>
      event({ ...far, project, message_id: project, cost_usd: 1, billing: "free", priced_by: "table" })),
    labels: [{ ...far, harness: "claude-code", ts: "2026-12-02T10:00:00.000Z", project: SOURCE, unit: "0001-far",
      variant: "opus", role: "implementer", logged_project: SOURCE }],
  });
}

// The stored rows that no move may change: those of another device and, once shipped, those of a third project.
const untouched = async (db) => {
  const rows = await serverRows(db);
  const elsewhere = (record) => record.device === "other" || record.project === OTHER;
  return [rows.events, rows.labels, rows.reads].map((list) => list.filter(elsewhere));
};

const ROLES = `SELECT e.session_id, l.unit, l.variant, l.role FROM usage_event e
  LEFT JOIN usage_label l ON l.label_key = e.label_key WHERE e.device = 'testdev'
  ORDER BY e.session_id, e.message_id`;

// Every event names the stored label of the rule, and the sums are those of the events.
async function assertDivided(db) {
  assert.deepEqual(await db.query(`SELECT message_id FROM usage_event WHERE label_key IS DISTINCT FROM
    usage_event_label(harness, session_id, device, home, project, ts)`), []);
  assert.deepEqual(await db.query(`SELECT message_id FROM usage_event e WHERE label_key IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM usage_label l WHERE l.label_key = e.label_key)`), []);
  await assertSumsEqualJoin(db);
}

// The server holds the variant usage of this device under the target alone.
async function assertMoved(db) {
  const rows = await serverRows(db);
  const ofDevice = (list) => list.filter((record) => record.device === "testdev");
  const projects = (list) => new Map(ofDevice(list).map((record) => [record.session_id, record.project]));
  for (const kind of ["events", "reads", "labels"]) {
    for (const session of MOVED_SESSIONS) assert.equal(projects(rows[kind]).get(session), TARGET, `${kind} ${session}`);
    assert.equal(projects(rows[kind]).get("b2"), SOURCE, kind);
    assert.equal(projects(rows[kind]).get("o1"), SOURCE, kind);
    assert.equal(projects(rows[kind]).get("o2"), OTHER, kind);
  }
  const labels = ofDevice(rows.labels).filter((label) => MOVED_SESSIONS.includes(label.session_id));
  assert.deepEqual(labels.map((label) => [label.session_id, label.role]).sort(), [...MOVED_ROLES].sort());
  assert.deepEqual(labels.filter((label) => label.project !== TARGET), []);
  await assertDivided(db);
}

const ROLES_BEFORE = [
  { session_id: "b1", unit: "0001-export", variant: "opus", role: "implementer" },
  { session_id: "b2", unit: "0001-export", variant: null, role: "planner" },
  { session_id: "o1", unit: "0001-export", variant: "opus", role: "specifier" },
  { session_id: "o2", unit: "0001-export", variant: "opus", role: "specifier" },
  { session_id: "v1", unit: "0001-export", variant: null, role: "implementer" },
];

for (const queued of [false, true]) {
  const state = queued ? "still queued" : "shipped";
  test(`on the server the usage that was ${state} is under the target after the move and one sync`, async () => {
    const db = await postgres.database();
    configure({ postgres: { dsn: db.dsn } });
    fill();
    await storeElsewhere(db);
    await runSync({ noShip: queued });
    // A third project's rows of this device are there only once shipped.
    const others = await untouched(db);
    if (!queued) assert.deepEqual(await db.query(ROLES), ROLES_BEFORE);

    await applied();
    await runSync();

    assert.deepEqual(await db.query(ROLES), ROLES_BEFORE);
    await assertMoved(db);
    assert.ok((await db.query("SELECT 1 FROM usage_scenario_hour WHERE project = $1", [TARGET])).length);
    const after = await untouched(db);
    assert.deepEqual(queued ? after.map((list) => list.filter((record) => record.device === "other")) : after, others);
  });
}

test("a cost that was corrected on the server alone stays after the move and the sync", async () => {
  const db = await postgres.database();
  configure({ postgres: { dsn: db.dsn } });
  fill();
  await runSync();
  await db.query("UPDATE usage_event SET cost_usd = 42 WHERE message_id = 'req-c-v1'");

  await applied();
  await runSync();

  const [row] = await db.query(
    "SELECT cost_usd::float AS cost, project FROM usage_event WHERE message_id = 'req-c-v1'");
  assert.deepEqual(row, { cost: 42, project: TARGET });
});

test("a second run moves nothing, and after later usage of a moved session it moves that alone", async () => {
  const db = await postgres.database();
  configure({ postgres: { dsn: db.dsn } });
  fill();
  await runSync();
  await applied();
  await runSync();
  const before = snapshot();

  const again = await applied();
  assert.match(again.stdout, /nothing to move/);
  assert.deepEqual(snapshot(), before);

  const later = { call: "c-late", time: "2026-12-02T12:00:00Z" };
  ccSession(VARIANT_HOME, [...turn("v1"), ...turn("v1", later)], "v1");
  writeTrace(VARIANT_HOME,
    [...TRACES().get(VARIANT_HOME), line("v1", null, "reviewer", { time: "2026-12-02T13:00:00Z" })]);
  await runSync();
  const found = await applied();
  assert.deepEqual(totals(found.stdout), [1, 1, 1, 1], found.stdout);
  await runSync();

  await assertDivided(db);
  const rows = await db.query(`SELECT e.message_id, e.project, l.role FROM usage_event e
    JOIN usage_label l ON l.label_key = e.label_key WHERE e.session_id = 'v1' ORDER BY e.ts`);
  assert.deepEqual(rows, [
    { message_id: "req-c-v1", project: TARGET, role: "implementer" },
    { message_id: "req-c-late", project: TARGET, role: "reviewer" },
  ]);
  assert.deepEqual(await db.query("SELECT 1 FROM usage_read WHERE session_id = 'v1' AND project <> $1", [TARGET]), []);
});

test("a run after one that ended between the server and the store ends as an uninterrupted one", async () => {
  const db = await postgres.database();
  configure({ postgres: { dsn: db.dsn } });
  fill();
  await runSync();
  const sink = new PostgresSink({ postgres: { dsn: db.dsn } });
  const selected = variantUsage(stored(), { from: SOURCE, to: TARGET, ownHome: area.home });
  const queued = { events: [], reads: [] };
  await moveOnServer(sink, { ...selected, queued }, { from: SOURCE, to: TARGET });
  await sink.close();
  await assertMoved(db);

  const found = await applied();
  assert.deepEqual(totals(found.stdout), [2, 2, 3, 2], found.stdout);
  await runSync();

  await assertMoved(db);
  assert.deepEqual(await db.query(ROLES), ROLES_BEFORE);
  assert.deepEqual(stored().events.filter((record) => record.project === TARGET).map((record) => record.session_id)
    .sort(), MOVED_SESSIONS);
});

async function refused(args, status, cause) {
  const before = contents();
  const result = await command(...args);
  assert.equal(result.code, status, result.stdout + result.stderr);
  assert.match(result.stderr, cause);
  assert.deepEqual(contents(), before);
}

const both = ["--from", SOURCE, "--to", TARGET];

test("each refusal exits with an error that names the cause and writes nothing", async () => {
  fill();
  await runSync({ noShip: true });

  await refused(["--from", SOURCE, "--to", SOURCE, "--apply"], 1, /are the same/);
  await refused(["--from", "~/x", "--to", join(area.home, "x")], 1, /are the same/);
  await refused([...both, "--apply"], 1, /Postgres cannot be reached/);
  configure({ postgres: { dsn: "postgres://u:p@127.0.0.1:1/db" } });
  await refused([...both, "--apply"], 1, /Postgres cannot be reached: .*ECONNREFUSED/);
  configure({ features: { units: false } });
  await refused(both, 1, /features\.units/);

  configure();
  await refused([...both, "--aply"], 2, /usage: move-variants/);
  await refused([...both, "stray"], 2, /usage: move-variants/);
  await refused(["--from", SOURCE], 2, /usage: move-variants/);
  await refused(["--to", TARGET], 2, /usage: move-variants/);
  await refused([...both, "--data-dir"], 2, /usage: move-variants/);
  await refused([...both, "--data-dir", join(area.root, "nowhere")], 1, /no local store at .*nowhere/);
});

test("a hash of an earlier form and an archive line that cannot be parsed refuse the run", async () => {
  fill();
  await runSync({ noShip: true });
  const path = join(area.dataDir, "events", "2026-12-02.jsonl");
  const archive = readFileSync(path, "utf8");
  writeFileSync(path, `${archive}{"torn\n`);
  await refused(both, 1, /2026-12-02\.jsonl:6/);
  writeFileSync(path, archive);

  const db = new DatabaseSync(join(area.dataDir, "state.sqlite"));
  db.exec("UPDATE archived SET hash = 'abc'");
  db.close();
  await refused(both, 1, /earlier form/);
});

test("a run without --apply reads what the write-ahead log holds and writes nothing beside the store", async () => {
  fill();
  await runSync({ noShip: true });
  const writer = new DatabaseSync(join(area.dataDir, "state.sqlite"));
  writer.exec("PRAGMA wal_autocheckpoint = 0; DELETE FROM outbox_read");
  const before = contents();
  const result = await move();
  assert.equal(result.code, 0, result.stderr);
  assert.deepEqual(totals(result.stdout), [2, 2, 3, 0], result.stdout);
  assert.deepEqual(contents(), before);
  writer.close();
});

test("a record to move without a line in its archive refuses the run", async () => {
  fill();
  await runSync({ noShip: true });
  const archive = files();
  const directory = (name) => join(area.dataDir, name);
  const without = (kind) => new RegExp(`of the ${kind} to move have no line in .*${kind}`);

  for (const kind of ["reads", "labels"]) {
    renameSync(directory(kind), directory(`${kind}.aside`));
    await refused(both, 1, without(kind));
    renameSync(directory(`${kind}.aside`), directory(kind));
  }

  chmodSync(directory("events"), 0o300);
  const unlisted = await move().finally(() => chmodSync(directory("events"), 0o700));
  assert.equal(unlisted.code, 1, unlisted.stdout);
  assert.match(unlisted.stderr, without("events"));

  const shard = join(area.dataDir, "events", "2026-12-02.jsonl");
  writeFileSync(shard, archive["events/2026-12-02.jsonl"].split("\n")
    .filter((text) => !text.includes('"message_id":"req-c-v1"')).join("\n"));
  await refused(both, 1, without("events"));
  writeFileSync(shard, archive["events/2026-12-02.jsonl"]);
});

test("an archive that is absent is no obstacle where nothing of its kind moves", async () => {
  fill();
  await runSync({ noShip: true });
  const db = new DatabaseSync(join(area.dataDir, "state.sqlite"));
  db.exec("DELETE FROM outbox_read");
  db.close();
  rmSync(join(area.dataDir, "reads"), { recursive: true });
  const result = await move();
  assert.equal(result.code, 0, result.stderr);
});

// Queued reads of an unrelated project, one more than a sync ships.
function queueMoreThanASyncShips() {
  const db = new DatabaseSync(join(area.dataDir, "state.sqlite"));
  db.prepare(`WITH RECURSIVE numbered(number) AS (SELECT 1 UNION ALL SELECT number + 1 FROM numbered LIMIT 100001)
    INSERT INTO outbox_read (pk, harness, device, day, ts, payload, synced, first_seen)
    SELECT 'queued-' || number, 'claude-code', 'testdev', '2026-01-01', '2026-01-01T00:00:00.000Z', ?, 0, 0
    FROM numbered`).run(JSON.stringify({ harness: "claude-code", session_id: "queued", project: OTHER }));
  db.close();
}

test("the move ships what it moves and was not shipped yet, however long the queue is", async () => {
  const db = await postgres.database();
  configure({ postgres: { dsn: db.dsn } });
  fill();
  await runSync({ noShip: true });
  queueMoreThanASyncShips();

  await applied();

  const rows = await serverRows(db);
  const moved = (list) => list.map((record) => [record.session_id, record.project]);
  const expected = MOVED_SESSIONS.map((session) => [session, TARGET]);
  assert.deepEqual(moved(rows.events), expected);
  assert.deepEqual(moved(rows.reads), expected);
  assert.deepEqual(await db.query(ROLES), ROLES_BEFORE.filter((row) => MOVED_SESSIONS.includes(row.session_id)));
  await assertDivided(db);
});

// Of the command alone: the next sync ships what is queued over the server's row, as it would without a move. A store
// with something queued is outside the supported usage, and a correction of a shipped event stays through the sync too.
test("the command itself keeps what the server holds of a queued event that is there", async () => {
  const db = await postgres.database();
  configure({ postgres: { dsn: db.dsn } });
  fill();
  await runSync();
  await db.query("UPDATE usage_event SET cost_usd = 42 WHERE message_id = 'req-c-v1'");
  const store = new DatabaseSync(join(area.dataDir, "state.sqlite"));
  store.exec("UPDATE outbox SET synced = 0");
  store.close();

  await applied();

  const [row] = await db.query(
    "SELECT cost_usd::float AS cost, project FROM usage_event WHERE message_id = 'req-c-v1'");
  assert.deepEqual(row, { cost: 42, project: TARGET });
});

test("a label that was shipped keeps the time it was synced", async () => {
  const db = await postgres.database();
  configure({ postgres: { dsn: db.dsn } });
  fill();
  await runSync();
  // Earlier and later than the server's clock, which may have been set back since.
  await db.query(`UPDATE usage_label SET synced_at = CASE session_id
    WHEN 'b1' THEN timestamptz '2099-01-01T00:00:00.123456Z' ELSE timestamptz '2026-12-02T10:00:00.123456Z' END`);
  const times = () => db.query(
    "SELECT session_id, role, synced_at::text FROM usage_label ORDER BY session_id, role");
  const before = await times();

  await applied();
  await runSync();

  assert.deepEqual(await times(), before);
});

// The server differs from the store: the run refuses before it changes either.
async function refusedOnServer(change, cause) {
  const db = await postgres.database();
  configure({ postgres: { dsn: db.dsn } });
  fill();
  await runSync();
  await change(db);
  const server = await serverRows(db);
  await refused([...both, "--apply"], 1, cause);
  assert.deepEqual(await serverRows(db), server);
}

test("an event or a read that the server holds under a third project refuses the run", async () => {
  for (const table of ["usage_event", "usage_read"]) {
    area.wipe();
    await refusedOnServer(
      (db) => db.query(`UPDATE ${table} SET project = $1 WHERE session_id = 'v1'`, [OTHER]),
      /under another project/);
  }
});

test("an event of the server that is not in the store, under a label that would move, refuses the run", async () => {
  await refusedOnServer(
    (db) => db.load({
      events: [event({ session_id: "v1", message_id: "only-on-the-server", home: VARIANT_HOME, project: SOURCE,
        ts: "2026-12-02T09:30:00Z", cost_usd: 1, billing: "free", priced_by: "table" })],
    }),
    /not in this device's store/);
});

const CHECKS = ["projects are repo roots", "unit traces", "reads recorded", "extra homes"];

test("no check of doctor that passed before the move fails after it", async () => {
  for (const target of ["/x/app-variants", "app-variants"]) {
    const db = await postgres.database();
    area.wipe();
    configure({ postgres: { dsn: db.dsn } });
    fill();
    await runSync({ noShip: true });
    const passed = async () => (await runDoctor({ only: CHECKS })).map(({ name, ok }) => [name, ok]);
    const before = await passed();
    assert.deepEqual(before.filter(([, ok]) => !ok), []);
    assert.equal(before.length, CHECKS.length);
    const result = await command("--from", SOURCE, "--to", target, "--apply");
    assert.equal(result.code, 0, result.stderr);
    assert.deepEqual(await passed(), before);
  }
});
