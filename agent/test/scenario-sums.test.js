// scenario-sums.test.js: the sums of the scenarios per hour, kept by the triggers of the schema (unit 0029,
// requirements 5 to 7 and 9 to 11), the migration that brings an existing database to that form, and writes at the
// same time.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { event } from "./helpers.js";
import { form, migration, throwawayPostgres, waits } from "./postgres.js";
import { beforeMigration008 } from "./reference.js";

const postgres = throwawayPostgres();
after(postgres.stop);

const MIGRATION = "008-store-scenario-sums.sql";

const COLUMNS = "hour, device, harness, model, project, billing, scenario, cache_model";
const ORDER = "ORDER BY 1, 2, 3, 4, 5, 6, 7, 8";
// Written out here and not by the functions of the schema, which this checks.
const JOINED = `SELECT date_trunc('hour', e.ts, 'UTC') AS hour, e.device, e.harness, e.model, e.project, e.billing,
    s.scenario, s.cache_model, count(*) AS responses,
    sum(e.input_tokens + e.output_tokens + e.reasoning_tokens) AS tokens,
    sum(e.cost_usd) AS actual_cost_usd, sum(s.cost_usd) AS scenario_cost_usd
  FROM usage_event e
  JOIN usage_scenario s ON s.harness = e.harness AND s.session_id = e.session_id AND s.message_id = e.message_id
  WHERE s.priced_by <> 'none'
  GROUP BY 1, 2, 3, 4, 5, 6, 7, 8 ${ORDER}`;
const SUMS = `SELECT ${COLUMNS}, responses, tokens, actual_cost_usd, scenario_cost_usd
  FROM usage_scenario_hour ${ORDER}`;

async function assertSumsEqualJoin(db, context = "") {
  assert.deepEqual(await db.query(SUMS), await db.query(JOINED), context);
}

const at = (time) => `2026-12-02T${time}.000Z`;

const usage = (message_id, time, over = {}) => event({
  device: "d1", session_id: "s1", message_id, ts: at(time), model: "m1", project: "/x/alpha", billing: "local",
  priced_by: "table", cost_usd: 1, input_tokens: 100, output_tokens: 10, reasoning_tokens: 1, ...over,
});

const elsewhere = { device: "d2", harness: "codex", session_id: "s2" };

const events = [
  usage("on-the-hour", "10:00:00"),
  usage("same-hour", "10:30:00"),
  usage("no-model", "10:45:00", { model: null }),
  usage("no-project", "11:15:00", { project: null, billing: "api" }),
  usage("free", "12:00:00", { ...elsewhere, billing: "free" }),
  usage("later", "13:20:00", elsewhere),
];

const scenarioOf = ({ harness, session_id, message_id }, scenario, cost_usd, over = {}) => ({
  harness, session_id, message_id, scenario, cost_usd, cache_model: "full", priced_by: "table",
  priced_at: at("23:00:00"), ...over,
});

const scenarios = events.flatMap((row) => [
  scenarioOf(row, "p/full", 2, row.message_id === "same-hour" ? { cache_model: "none" } : {}),
  scenarioOf(row, "p/read", 3,
    { cache_model: "read-only", ...(row.message_id === "no-model" ? { priced_by: "none" } : {}) }),
]);

const sumRows = async (db) => (await db.query("SELECT count(*)::int AS rows FROM usage_scenario_hour"))[0].rows;
const costs = async (db) => db.query(`SELECT harness, session_id, message_id, scenario, cost_usd, priced_at
  FROM usage_scenario ORDER BY 1, 2, 3, 4`);
const eventCosts = async (db) => db.query(`SELECT harness, session_id, message_id, cost_usd, priced_at
  FROM usage_event ORDER BY 1, 2, 3`);

async function loaded() {
  const db = await postgres.database();
  const sink = await db.sink();
  await sink.upsert(events);
  await sink.upsertScenarios(scenarios);
  return { db, sink };
}

test("new events and their scenario rows, and both upserted again unchanged", async () => {
  const { db, sink } = await loaded();
  await assertSumsEqualJoin(db, "stored");
  assert.ok(await sumRows(db) > 0, "nothing is summed");
  await sink.upsert(events);
  await assertSumsEqualJoin(db, "events again");
  await sink.upsertScenarios(scenarios);
  await assertSumsEqualJoin(db, "scenarios again");
});

test("an event that is upserted with another value of one column", async () => {
  const { db, sink } = await loaded();
  let [row] = events;
  const changes = [
    { device: "d3" }, { model: "m2" }, { model: null }, { project: "/x/beta" }, { project: null },
    { billing: "api" }, { cost_usd: 7 }, { input_tokens: 1000 }, { output_tokens: 1000 }, { reasoning_tokens: 1000 },
    { ts: at("15:00:00") }, {},
  ];
  // Each change is laid over the row as it was last sent, so that it differs from the stored one in its column alone.
  for (const change of changes) {
    row = { ...row, ...change };
    await sink.upsert([row]);
    await assertSumsEqualJoin(db, JSON.stringify(change));
  }
});

test("a scenario row that is upserted with another cost, cache model or priced_by, from and to none", async () => {
  const { db, sink } = await loaded();
  let [row] = scenarios;
  const changes = [
    { cost_usd: 9 }, { cache_model: "none" }, { priced_by: "override" }, { priced_by: "none" }, { cost_usd: 4 },
    { priced_by: "table" }, {},
  ];
  for (const change of changes) {
    row = { ...row, ...change };
    await sink.upsertScenarios([row]);
    await assertSumsEqualJoin(db, JSON.stringify(change));
  }
});

test("a scenario that is added later for events stored before it", async () => {
  const { db, sink } = await loaded();
  await sink.upsertScenarios(events.map((row) => scenarioOf(row, "p/later", 5)), { batchSize: 2 });
  await assertSumsEqualJoin(db);
  assert.ok((await db.query("SELECT 1 FROM usage_scenario_hour WHERE scenario = 'p/later'")).length);
});

const README_DELETE = `DELETE FROM usage_scenario s USING usage_event e
  WHERE s.harness = e.harness AND s.session_id = e.session_id AND s.message_id = e.message_id
    AND e.device = 'd1' AND s.scenario IN ('p/read')`;

test("statements entered by hand keep the sums, and a sum without rows is gone", async () => {
  const { db, sink } = await loaded();
  const statements = [
    README_DELETE,
    "DELETE FROM usage_event WHERE message_id = 'on-the-hour'",
    "UPDATE usage_scenario SET scenario = 'p/renamed' WHERE scenario = 'p/full'",
    "UPDATE usage_event SET project = '/x/renamed' WHERE project = '/x/alpha'",
    "DELETE FROM usage_event WHERE device = 'd1'",
  ];
  for (const statement of statements) {
    await db.query(statement);
    await assertSumsEqualJoin(db, statement);
  }
  await sink.upsert([{ ...events[0], home: "/h" }]);
  await sink.upsertLabels([{
    harness: "claude-code", device: "d1", home: "/h", session_id: "s1", project: "/x/alpha", ts: at("14:00:00"),
    unit: "0001-a", variant: null, role: "implementer", logged_project: "/x/alpha",
  }]);
  assert.ok((await db.query("SELECT 1 FROM usage_event WHERE label_key IS NOT NULL")).length, "no event attributed");
  await assertSumsEqualJoin(db, "a label");
  await db.query("DELETE FROM usage_scenario");
  assert.equal(await sumRows(db), 0);
  await sink.upsertScenarios(scenarios.filter((row) => row.harness === "codex"));
  await assertSumsEqualJoin(db, "stored again");
  await db.query("TRUNCATE usage_event CASCADE");
  assert.equal(await sumRows(db), 0);
});

const DELETE_BOTH = `WITH gone AS (DELETE FROM usage_scenario WHERE message_id = 'same-hour')
  DELETE FROM usage_event WHERE message_id = 'same-hour'`;
const DELETE_BOTH_READ = `WITH gone AS (DELETE FROM usage_scenario WHERE message_id = 'same-hour' RETURNING message_id)
  DELETE FROM usage_event WHERE message_id IN (SELECT message_id FROM gone)`;
const UPDATE_BOTH = `WITH moved AS (UPDATE usage_event SET model = 'm9' WHERE message_id = 'same-hour')
  UPDATE usage_scenario SET cost_usd = 8 WHERE message_id = 'same-hour'`;

test("statements that cannot be kept right are refused, and store nothing", async () => {
  const { db } = await loaded();
  const client = await db.connect();
  const refused = async (statements, reason) => {
    const before = [await db.query(SUMS), await costs(db), await eventCosts(db)];
    for (const statement of statements.slice(0, -1)) await client.query(statement);
    await assert.rejects(client.query(statements.at(-1)), reason, statements.at(-1));
    await client.query("ROLLBACK");
    assert.deepEqual([await db.query(SUMS), await costs(db), await eventCosts(db)], before);
    await client.query("UPDATE usage_scenario SET cost_usd = cost_usd + 1 WHERE message_id = 'later'");
    await assertSumsEqualJoin(db, "the next statement");
  };
  for (const statement of [DELETE_BOTH, DELETE_BOTH_READ, UPDATE_BOTH]) {
    await refused([statement], /one statement cannot/);
  }
  for (const level of ["REPEATABLE READ", "SERIALIZABLE"]) {
    const begin = `BEGIN ISOLATION LEVEL ${level}`;
    await refused([begin, "UPDATE usage_event SET model = 'm9'"], /default isolation/);
    await refused([begin, "DELETE FROM usage_scenario"], /default isolation/);
  }
});

test("a statement that inserts an event and its scenario row is stored", async () => {
  const { db } = await loaded();
  await db.query(`WITH new AS (
      INSERT INTO usage_event (harness, device, session_id, message_id, ts, cost_usd)
      VALUES ('junie', 'd1', 's9', 'with', '2026-12-02T10:00:00Z', 1) RETURNING harness, session_id, message_id)
    INSERT INTO usage_scenario (harness, session_id, message_id, scenario, cost_usd, priced_by)
    SELECT harness, session_id, message_id, 'p/full', 2, 'table' FROM new`);
  await assertSumsEqualJoin(db);
  assert.ok((await db.query("SELECT 1 FROM usage_scenario_hour WHERE harness = 'junie'")).length);
});

test("an event that is replaced at its former key, in one statement, takes over the scenario rows", async () => {
  const { db } = await loaded();
  // The insert reads the update's rows, so that the key is free when it inserts.
  await db.query(`WITH moved AS (
      UPDATE usage_event SET message_id = 'moved' WHERE message_id = 'on-the-hour' RETURNING harness, session_id)
    INSERT INTO usage_event (harness, device, session_id, message_id, ts, cost_usd)
    SELECT harness, 'd9', session_id, 'on-the-hour', '2026-12-02T18:00:00Z', 5 FROM moved`);
  await assertSumsEqualJoin(db);
  assert.ok((await db.query("SELECT 1 FROM usage_scenario_hour WHERE device = 'd9'")).length, "nothing moved");
});

// Longer than one entry of a B-tree holds beside the other columns, and not to be compressed.
const LONG_PROJECT = `/x/${Array.from({ length: 83 }, (_, index) =>
  createHash("md5").update(String(index)).digest("hex")).join("")}`;

test("a project as long as the index of the events takes is summed, by a sync and by the migration", async () => {
  const long = { ...events[0], project: LONG_PROJECT };
  const rows = [scenarioOf(long, "p/full", 2)];
  const fresh = await postgres.database();
  const freshSink = await fresh.sink();
  await freshSink.upsert([long]);
  await freshSink.upsertScenarios(rows);
  await assertSumsEqualJoin(fresh, "a sync");

  const older = await postgres.database();
  await beforeMigration008(older);
  const olderSink = await older.sink();
  await olderSink.upsert([long]);
  await olderSink.upsertScenarios(rows);
  await older.query(migration(MIGRATION));
  await assertSumsEqualJoin(older, "the migration");
});

const MODEL_CHANGE = "UPDATE usage_event SET model = 'm2' WHERE message_id = 'on-the-hour'";
const SCENARIO_INSERT = `INSERT INTO usage_scenario (harness, session_id, message_id, scenario, cost_usd, priced_by)
  VALUES ('claude-code', 's1', 'on-the-hour', 'p/new', 6, 'table')`;

for (const [name, first, second] of [
  ["a change of an event, then its scenario row", MODEL_CHANGE, SCENARIO_INSERT],
  ["a scenario row, then a change of its event", SCENARIO_INSERT, MODEL_CHANGE],
]) {
  test(`${name}, at the same time: the second waits, and the sums are right`, async () => {
    const { db } = await loaded();
    const holder = await db.connect();
    const other = await db.connect();
    await holder.query("BEGIN");
    await holder.query(first);
    const statement = other.query(second);
    const waited = await waits(db, statement);
    await holder.query("COMMIT");
    await statement;
    assert.ok(waited, "the second did not wait for the first");
    await assertSumsEqualJoin(db);
  });
}

test("two devices that sync at the same time leave the sums of one after the other", async () => {
  // Two devices with sessions of the same names, so that no event of one has the key of an event of the other.
  const of = (device) => {
    const own = events.map((row) => ({ ...row, device, session_id: `${device}-${row.session_id}` }));
    return { events: own, scenarios: own.flatMap((row) => [scenarioOf(row, "p/full", 2), scenarioOf(row, "p/b", 3)]) };
  };
  const ship = async (sink, rows) => {
    await sink.upsert(rows.events, { batchSize: 1 });
    await sink.upsertScenarios(rows.scenarios, { batchSize: 2 });
  };
  const reversed = (rows) => ({ events: rows.events.toReversed(), scenarios: rows.scenarios.toReversed() });

  const inTurn = await postgres.database();
  for (const device of ["d1", "d3"]) await ship(await inTurn.sink(), of(device));
  const together = await postgres.database();
  await Promise.all([ship(await together.sink(), of("d1")), ship(await together.sink(), reversed(of("d3")))]);
  assert.deepEqual(await together.query(SUMS), await inTurn.query(SUMS));
  await assertSumsEqualJoin(together);
});

const TABLES = ["usage_event", "usage_scenario", "usage_read", "usage_label"];

const stored = async (db) => Promise.all(TABLES.map(async (table) =>
  (await db.query(`SELECT to_jsonb(row) AS stored FROM ${table} row ORDER BY 1`)).map((entry) => entry.stored)));

async function beforeTheMigration() {
  const db = await postgres.database();
  await beforeMigration008(db);
  const sink = await db.sink();
  await sink.upsert(events);
  await sink.upsertScenarios(scenarios);
  return { db, sink };
}

test("migration 008 sums what was stored before it, can be run again and repairs the sums", async () => {
  const fresh = await form(await postgres.database());
  const { db, sink } = await beforeTheMigration();
  await sink.upsertReads([{
    harness: "claude-code", device: "d1", session_id: "s1", call_id: "call", run: "run", role: "implementer",
    ts: at("10:00:00"), project: "/x/alpha", path: "a.md", whole: true, chars: 8, tokens: 2,
  }]);
  await sink.upsertLabels([{
    harness: "claude-code", device: "d1", home: "/h", session_id: "s1", project: "/x/alpha", ts: at("14:00:00"),
    unit: "0001-a", variant: null, role: "implementer", logged_project: "/x/alpha",
  }]);
  const before = await stored(db);
  assert.ok(before.every((rows) => rows.length > 0), "a table holds nothing to compare");
  for (const run of ["first run", "second run"]) {
    await db.query(migration(MIGRATION));
    await assertSumsEqualJoin(db, run);
    assert.deepEqual(await stored(db), before, run);
    assert.deepEqual(await form(db), fresh, run);
  }
  await db.query("ALTER TABLE usage_scenario DISABLE TRIGGER USER");
  await db.query("UPDATE usage_scenario SET cost_usd = 99 WHERE message_id = 'later'");
  await db.query("ALTER TABLE usage_scenario ENABLE TRIGGER USER");
  assert.notDeepEqual(await db.query(SUMS), await db.query(JOINED), "the sums are not wrong");
  await db.query(migration(MIGRATION));
  await assertSumsEqualJoin(db, "repaired");
});

const lockWaiters = async (db) => (await db.query(`SELECT count(*)::int AS waiting FROM pg_stat_activity
  WHERE datname = current_database() AND wait_event_type = 'Lock'`))[0].waiting;

test("a sync that arrives while the migration runs waits for it, and leaves the sums right", async () => {
  const { db, sink } = await beforeTheMigration();
  const sql = migration(MIGRATION);
  const holder = await db.connect();
  await holder.query(sql.slice(0, sql.indexOf("\nCOMMIT;")));
  const scenarioBatch = sink.upsertScenarios(events.map((row) => scenarioOf(row, "p/meanwhile", 4)));
  assert.ok(await waits(db, scenarioBatch), "the scenario rows did not wait");
  const eventBatch = sink.upsert(events.map((row) => ({ ...row, model: "m3" })));
  for (let attempt = 0; attempt < 300 && await lockWaiters(db) < 2; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(await lockWaiters(db), 2, "the events did not wait");
  await holder.query("COMMIT");
  await Promise.all([scenarioBatch, eventBatch]);
  await assertSumsEqualJoin(db);
});

test("nothing of the sums computes a cost, and no stored cost or time of pricing changes", async () => {
  const { db, sink } = await loaded();
  const functions = await db.query(`SELECT proname, pg_get_functiondef(oid) AS text FROM pg_proc
    WHERE pronamespace = 'public'::regnamespace
      AND (proname LIKE 'usage_scenario_hour%' OR proname = 'usage_event_delete_scenarios')`);
  assert.equal(functions.length, 7);
  for (const { proname, text } of functions) assert.doesNotMatch(text, /rate_/, proname);
  const before = [await costs(db), await eventCosts(db)];
  await sink.upsert(events);
  await db.query("UPDATE usage_event SET project = '/x/renamed'");
  await db.query("UPDATE usage_scenario SET scenario = scenario || '-renamed'");
  await db.query(migration(MIGRATION));
  const [after_, eventsAfter] = [await costs(db), await eventCosts(db)];
  assert.deepEqual(after_.map(({ scenario, ...row }) => row), before[0].map(({ scenario, ...row }) => row));
  assert.deepEqual(eventsAfter, before[1]);
});
