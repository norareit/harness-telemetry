// stored-attribution.test.js: the label of each event, stored by the triggers of the schema (unit 0027, requirements 3
// to 8), the migration that brings an existing database to that form, and syncs at the same time.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { ccSession, ccTurn, inProcessArea, traceLine, writeTrace } from "./helpers.js";
import { migration, throwawayPostgres } from "./postgres.js";
import { COMPUTED, STORED, beforeMigration007, createReferenceViews, referenceSet } from "./reference.js";

const area = inProcessArea();
after(area.cleanup);
const postgres = throwawayPostgres();
after(postgres.stop);

const { runSync } = await import("../src/sync.js");
const { labelKey } = await import("../src/record.js");

const ORDER = "ORDER BY harness, session_id, message_id";

// The stored label and both views are what the views of unit 0022 give over the same rows.
async function assertAsReference(db, context = "") {
  assert.deepEqual(await db.query(STORED), await db.query(COMPUTED), `stored ${context}`);
  for (const [view, order] of [["attributed", ORDER], ["attributed_price", `${ORDER}, price`]]) {
    assert.deepEqual(await db.query(`SELECT * FROM usage_${view} ${order}`),
      await db.query(`SELECT * FROM reference_${view} ${order}`), `${view} ${context}`);
  }
}

async function referenceDatabase() {
  const db = await postgres.database();
  await createReferenceViews(db);
  return db;
}

test("the stored attribution of a set of events and labels is what the views of unit 0022 give", async () => {
  const db = await referenceDatabase();
  await db.load(referenceSet);
  await assertAsReference(db);
  const units = await db.query("SELECT DISTINCT unit FROM usage_attributed WHERE unit IS NOT NULL ORDER BY 1");
  assert.deepEqual(units.map((row) => row.unit), ["0001-a", "0002-b", "0003-home", "0004-device", "0009-other"],
    "the set holds no longer what it is made to hold");
});

function permutations(items) {
  if (items.length <= 1) return [items];
  return items.flatMap((first, index) =>
    permutations(items.toSpliced(index, 1)).map((rest) => [first, ...rest]));
}

const { events, labels } = referenceSet;
const between = events.find((event) => event.message_id === "between");
const [specifier, planner] = labels;
const variant = labels.find((label) => label.variant === "opus");

test("one event and three labels, in every order of arrival, after each statement", async () => {
  const db = await referenceDatabase();
  const sink = await db.sink();
  const arrivals = [
    ["event", () => sink.upsert([between])],
    ["specifier", () => sink.upsertLabels([specifier])],
    ["planner", () => sink.upsertLabels([planner])],
    ["variant", () => sink.upsertLabels([variant])],
  ];
  for (const order of permutations(arrivals)) {
    await db.query("TRUNCATE usage_event, usage_label CASCADE");
    const seen = [];
    for (const [name, arrive] of order) {
      await arrive();
      seen.push(name);
      await assertAsReference(db, `after ${seen.join(", ")}`);
    }
  }
});

test("an event that is stored again with another time, project or home is attributed by what it holds", async () => {
  const db = await referenceDatabase();
  const sink = await db.sink();
  await db.load(referenceSet);
  const changes = [
    { ts: "2026-12-02T12:30:00.000Z" }, { project: "/x/beta" }, { home: "/h2" }, { home: null }, {},
  ];
  for (const change of changes) {
    await sink.upsert([{ ...between, ...change }]);
    await assertAsReference(db, JSON.stringify(change));
  }
});

test("a home that is set on an event whose label is stored attributes it", async () => {
  const db = await referenceDatabase();
  const sink = await db.sink();
  await sink.upsert([{ ...between, home: null }]);
  await sink.upsertLabels([planner]);
  await assertAsReference(db, "without a home");
  const { harness, session_id, message_id, device } = between;
  await sink.upsertHomes([{ harness, session_id, message_id, device, home: "/h1" }]);
  await assertAsReference(db, "with a home");
  assert.equal((await db.query(STORED))[0].unit_role, "planner");
});

test("a sync with the units flag disabled ships events that the stored labels attribute", async () => {
  const db = await referenceDatabase();
  const config = (units) => area.writeConfig({ postgres: { dsn: db.dsn }, features: { units } });
  const at = (time) => ({ timestamp: `2026-12-02T${time}Z` });
  config(true);
  ccSession(area.home, [ccTurn("first", at("09:00:00"))]);
  writeTrace(area.home, [traceLine({ time: "2026-12-02T12:00:00Z" })]);
  await runSync({});
  config(false);
  ccSession(area.home, [ccTurn("first", at("09:00:00")), ccTurn("second", at("10:00:00"))]);
  await runSync({});
  assert.deepEqual((await db.query(STORED)).map((row) => [row.message_id, row.unit]),
    [["first", "0001-export"], ["second", "0001-export"]]);
  await assertAsReference(db);
});

const LABEL_INSERT = `INSERT INTO usage_label (label_key, harness, device, home, session_id, ts, project, unit, role)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`;
const EVENT_INSERT = `INSERT INTO usage_event (harness, device, home, session_id, message_id, ts, project)
  VALUES ($1, $2, $3, $4, $5, $6, $7)`;

const eventValues = [between.harness, between.device, between.home, between.session_id, between.message_id,
  between.ts, between.project];
const labelValues = () => [labelKey(planner), planner.harness, planner.device, planner.home, planner.session_id,
  planner.ts, planner.project, planner.unit, planner.role];

// Whether `statement` waits for a lock and does not finish.
async function waits(db, statement) {
  let done = false;
  statement.then(() => { done = true; }, () => { done = true; });
  for (let attempt = 0; attempt < 300 && !done; attempt += 1) {
    const locked = await db.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
    if (locked.length) return true;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return false;
}

for (const [name, first, second] of [
  ["an event, then its label", () => [EVENT_INSERT, eventValues], () => [LABEL_INSERT, labelValues()]],
  ["a label, then its event", () => [LABEL_INSERT, labelValues()], () => [EVENT_INSERT, eventValues]],
]) {
  test(`${name}, stored at the same time: the second waits, and the event is attributed`, async () => {
    const db = await referenceDatabase();
    const holder = await db.connect();
    const other = await db.connect();
    await holder.query("BEGIN");
    await holder.query(...first());
    const statement = other.query(...second());
    const waited = await waits(db, statement);
    await holder.query("COMMIT");
    await statement;
    assert.ok(waited, "the second did not wait for the first");
    assert.equal((await db.query(STORED))[0].unit_role, "planner");
  });
}

test("two devices that sync at the same time leave the attribution of one after the other", async () => {
  // Two devices with sessions of the same names, so that no event of one has the key of an event of the other.
  const of = (device) => {
    const rows = (list) => list.filter((row) => row.device !== "d2")
      .map((row) => ({ ...row, device, session_id: `${device}-${row.session_id}` }));
    return { events: rows(events), labels: rows(labels) };
  };
  const ship = async (sink, { events: own, labels: ownLabels }) => {
    for (let start = 0; start < own.length; start += 2) await sink.upsert(own.slice(start, start + 2));
    for (const label of ownLabels) await sink.upsertLabels([label]);
  };
  const reversed = ({ events: own, labels: ownLabels }) =>
    ({ events: own.toReversed(), labels: ownLabels.toReversed() });
  const attributed = async (db) => db.query(`SELECT * FROM usage_attributed ${ORDER}`);

  const inTurn = await referenceDatabase();
  for (const device of ["d1", "d3"]) await ship(await inTurn.sink(), of(device));
  const together = await referenceDatabase();
  await Promise.all([ship(await together.sink(), of("d1")), ship(await together.sink(), reversed(of("d3")))]);
  assert.deepEqual(await attributed(together), await attributed(inTurn));
  await assertAsReference(together);
});

const TABLES = ["usage_event", "usage_scenario", "usage_read", "usage_label"];

// Every stored column of the tables, without the one the migration adds, which `usage_label` had before as its key.
const stored = async (db) => Promise.all(TABLES.map(async (table) => {
  const columns = table === "usage_event" ? "to_jsonb(row) - 'label_key'" : "to_jsonb(row)";
  return (await db.query(`SELECT ${columns} AS stored FROM ${table} row ORDER BY 1`)).map((entry) => entry.stored);
}));

const read = {
  harness: "claude-code", device: "d1", session_id: "s1", call_id: "call", run: "run", role: "implementer",
  ts: "2026-12-02T10:00:00.000Z", project: "/x/alpha", path: "a.md", whole: true, chars: 8, tokens: 2,
};

const FORM = {
  columns: `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name NOT LIKE 'reference%' ORDER BY 1, 2`,
  indexes: "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1",
  triggers: `SELECT tgname, tgenabled, pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1`,
  functions: `SELECT proname, pg_get_functiondef(oid) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
    ORDER BY 1`,
  // The views this unit adds or changes, and `usage_run`, whose `SELECT *` takes the columns there when it is made.
  views: `SELECT viewname, definition FROM pg_views WHERE schemaname = 'public'
    AND viewname IN ('usage_run', 'usage_scenario_name', 'usage_attributed', 'usage_attributed_price') ORDER BY 1`,
};

async function form(db) {
  const parts = {};
  for (const [name, sql] of Object.entries(FORM)) parts[name] = await db.query(sql);
  return parts;
}

test("migration 007 attributes what was stored before it, can be run again and changes nothing stored", async () => {
  const fresh = await form(await postgres.database());
  const db = await postgres.database();
  await beforeMigration007(db);
  await createReferenceViews(db);
  await db.load(referenceSet);
  await (await db.sink()).upsertReads([read]);
  const before = await stored(db);
  assert.ok(before.every((rows) => rows.length > 0), "a table holds nothing to compare");
  for (const run of ["first run", "second run"]) {
    await db.query(migration("007-store-attribution.sql"));
    await assertAsReference(db, run);
    assert.deepEqual(await stored(db), before, run);
    assert.deepEqual(await form(db), fresh, run);
  }
});
