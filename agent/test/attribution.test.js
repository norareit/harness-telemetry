// attribution.test.js: which label a usage event belongs to (unit 0022, requirements 5, 6, 7, 8 and 12), by the views
// of the schema, over events and labels that real syncs stored.

import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { attributionDatabase, ccSession, ccTurn, inProcessArea, traceLine, writeTrace } from "./helpers.js";

const area = inProcessArea();
after(area.cleanup);
beforeEach(() => area.wipe());

const { runSync } = await import("../src/sync.js");
const { FIELD_ORDER, LABEL_FIELD_ORDER } = await import("../src/record.js");
const { SCENARIO_COLUMNS } = await import("../src/sink-postgres.js");

const sync = () => runSync({ noShip: true });
const columns = {
  usage_event: FIELD_ORDER,
  usage_label: ["label_key", ...LABEL_FIELD_ORDER],
  usage_scenario: SCENARIO_COLUMNS,
};

function database({ scenarios = [], reverseLabels = false } = {}) {
  const labels = area.rows("SELECT pk, payload FROM outbox_label ORDER BY pk")
    .map((row) => ({ label_key: row.pk, ...JSON.parse(row.payload) }));
  if (reverseLabels) labels.reverse();
  return attributionDatabase({ columns, events: area.events(), labels, scenarios });
}

// The unit, variant and role of each event, by message id.
function attributed(options) {
  const db = database(options);
  const rows = db.prepare("SELECT message_id, unit, variant, unit_role FROM usage_attributed").all();
  db.close();
  return Object.fromEntries(rows.map((row) =>
    [row.message_id, row.unit === null ? null : [row.unit, row.variant, row.unit_role]]));
}

const at = (time) => ({ timestamp: `2026-12-02T${time}Z` });
const line = (time, over) => traceLine({ time: `2026-12-02T${time}Z`, ...over });

test("an event belongs to the first label at or after its time, and after the last one to the last", async () => {
  ccSession(area.home, [
    ccTurn("before", at("09:00:00")), ccTurn("at", at("10:00:00")), ccTurn("between", at("10:30:00")),
    ccTurn("last", at("12:00:00")),
  ]);
  writeTrace(area.home, [line("10:00:00", { role: "specifier" }), line("11:00:00", { role: "planner" })]);
  await sync();
  assert.deepEqual(attributed(), {
    before: ["0001-export", null, "specifier"], at: ["0001-export", null, "specifier"],
    between: ["0001-export", null, "planner"], last: ["0001-export", null, "planner"],
  });
});

test("of two labels of one time the same one is taken, in either order of insertion", async () => {
  ccSession(area.home, [ccTurn("event", at("09:00:00"))]);
  writeTrace(area.home, [line("10:00:00", { role: "specifier" }), line("10:00:00", { role: "planner" })]);
  await sync();
  assert.deepEqual(attributed(), attributed({ reverseLabels: true }));
  const db = database();
  assert.equal(db.prepare("SELECT count(*) AS count FROM usage_attributed").get().count, 1);
  db.close();
});

test("one session with labels of two units and of two projects", async () => {
  const other = join(area.root, "other");
  mkdirSync(join(other, ".git"), { recursive: true });
  ccSession(area.home, [
    ccTurn("first", at("09:00:00")), ccTurn("second", at("10:30:00")),
    ccTurn("elsewhere", { ...at("10:45:00"), cwd: other }),
  ]);
  writeTrace(area.home, [
    line("10:00:00", { unit: "0001-a" }), line("11:00:00", { unit: "0002-b" }),
    line("10:50:00", { unit: "0009-other", project: other }),
  ]);
  await sync();
  assert.deepEqual(attributed(), {
    first: ["0001-a", null, "implementer"], second: ["0002-b", null, "implementer"],
    elsewhere: ["0009-other", null, "implementer"],
  });
});

test("a line of an extra home that names a session of the user's own labels nothing of it, under one project",
  async () => {
    area.writeConfig({ homes: [{ home: area.box, project: "/p" }] });
    ccSession(area.home, [ccTurn("own", at("09:00:00"))]);
    ccSession(area.box, [ccTurn("boxed", { sessionId: "sess2", ...at("09:00:00") })], "sess2");
    writeTrace(area.box, [line("10:00:00"), line("10:00:00", { session: "sess2" })]);
    await sync();
    assert.deepEqual(attributed(), { own: null, boxed: ["0001-export", null, "implementer"] });
  });

test("a label of another device, or an event without a home, attributes nothing", async () => {
  ccSession(area.home, [ccTurn("event", at("09:00:00"))]);
  writeTrace(area.home, [line("10:00:00")]);
  await sync();
  const events = area.events();
  const labels = area.rows("SELECT pk, payload FROM outbox_label").map((row) =>
    ({ label_key: row.pk, ...JSON.parse(row.payload) }));
  for (const change of [{ events, labels: labels.map((label) => ({ ...label, device: "other" })) },
    { events: events.map((event) => ({ ...event, home: null })), labels }]) {
    const db = attributionDatabase({ columns, ...change });
    assert.equal(db.prepare("SELECT unit FROM usage_attributed").get().unit, null);
    db.close();
  }
});

test("a label that arrives after the usage attributes it, and no stored event changes", async () => {
  ccSession(area.home, [ccTurn("event", at("09:00:00"))]);
  await sync();
  const before = area.events();
  assert.deepEqual(attributed(), { event: null });
  writeTrace(area.home, [line("10:00:00")]);
  await sync();
  assert.deepEqual(attributed(), { event: ["0001-export", null, "implementer"] });
  assert.deepEqual(area.events(), before);
});

test("a variant and the shared work are two units, each with its own usage", async () => {
  ccSession(area.home, [ccTurn("shared", at("09:00:00")), ccTurn("opus", at("10:30:00"))]);
  writeTrace(area.home, [line("10:00:00", { role: "specifier" }), line("11:00:00", { variant: "opus" })]);
  await sync();
  const db = database();
  const keys = db.prepare("SELECT unit_key FROM usage_attributed ORDER BY ts").all().map((row) => row.unit_key);
  db.close();
  assert.deepEqual(keys, ['["p", "0001-export", null]', '["p", "0001-export", "opus"]']);
});

test("a scenario prices each event it has a price for, and the sum over the rows of a price is that of all events",
  async () => {
    ccSession(area.home, [ccTurn("one", at("09:00:00")), ccTurn("two", at("10:30:00"))]);
    writeTrace(area.home, [line("10:00:00")]);
    await sync();
    const scenario = (message_id, scenario, cost_usd, priced_by = "table") =>
      ({ harness: "claude-code", session_id: "sess1", message_id, scenario, cost_usd, priced_by });
    const db = database({ scenarios: [
      scenario("one", "some", 2), scenario("one", "none", 0, "none"), scenario("two", "none", 0, "none"),
    ] });
    const sums = db.prepare(`SELECT price, count(*) AS events, count(*) - count(cost_usd) AS unpriced,
      sum(cost_usd) AS cost, sum(tokens) AS tokens FROM usage_attributed_price GROUP BY price ORDER BY price`).all();
    db.close();
    const actual = area.events().reduce((sum, event) => sum + event.cost_usd, 0);
    assert.deepEqual(sums.map((row) => ({ ...row })), [
      { price: "list price", events: 2, unpriced: 0, cost: actual, tokens: 220 },
      { price: "none", events: 2, unpriced: 2, cost: null, tokens: 220 },
      { price: "some", events: 2, unpriced: 1, cost: 2, tokens: 220 },
    ]);
  });
