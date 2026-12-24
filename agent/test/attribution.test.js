// attribution.test.js: which label a usage event belongs to (unit 0022, requirements 5, 6, 7, 8 and 12), by the views
// of the schema, over events and labels that real syncs stored.

import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { ccSession, ccTurn, inProcessArea, traceLine, writeTrace } from "./helpers.js";
import { throwawayPostgres } from "./postgres.js";

const area = inProcessArea();
after(area.cleanup);
const postgres = throwawayPostgres();
after(postgres.stop);
beforeEach(() => area.wipe());

const { runSync } = await import("../src/sync.js");
const sync = () => runSync({ noShip: true });

async function database({ events = area.events(), labels, scenarios = [], reverseLabels = false } = {}) {
  const stored = labels ?? area.rows("SELECT payload FROM outbox_label ORDER BY pk").map((row) =>
    JSON.parse(row.payload));
  const db = await postgres.database();
  await db.load({ events, scenarios, labels: reverseLabels ? stored.toReversed() : stored });
  return db;
}

// The unit, variant and role of each event, by message id.
async function attributed(options) {
  const db = await database(options);
  const rows = await db.query("SELECT message_id, unit, variant, unit_role FROM usage_attributed");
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
  assert.deepEqual(await attributed(), {
    before: ["0001-export", null, "specifier"], at: ["0001-export", null, "specifier"],
    between: ["0001-export", null, "planner"], last: ["0001-export", null, "planner"],
  });
});

test("of two labels of one time the same one is taken, in either order of insertion", async () => {
  ccSession(area.home, [ccTurn("event", at("09:00:00"))]);
  writeTrace(area.home, [line("10:00:00", { role: "specifier" }), line("10:00:00", { role: "planner" })]);
  await sync();
  assert.deepEqual(await attributed(), await attributed({ reverseLabels: true }));
  const db = await database();
  assert.equal((await db.query("SELECT count(*) AS count FROM usage_attributed"))[0].count, "1");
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
  assert.deepEqual(await attributed(), {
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
    assert.deepEqual(await attributed(), { own: null, boxed: ["0001-export", null, "implementer"] });
  });

test("a label of another device, or an event without a home, attributes nothing", async () => {
  ccSession(area.home, [ccTurn("event", at("09:00:00"))]);
  writeTrace(area.home, [line("10:00:00")]);
  await sync();
  const events = area.events();
  const labels = area.rows("SELECT payload FROM outbox_label").map((row) => JSON.parse(row.payload));
  for (const change of [{ events, labels: labels.map((label) => ({ ...label, device: "other" })) },
    { events: events.map((event) => ({ ...event, home: null })), labels }]) {
    const db = await database(change);
    assert.equal((await db.query("SELECT unit FROM usage_attributed"))[0].unit, null);
  }
});

test("a label that arrives after the usage attributes it, and no stored event changes", async () => {
  ccSession(area.home, [ccTurn("event", at("09:00:00"))]);
  await sync();
  const before = area.events();
  assert.deepEqual(await attributed(), { event: null });
  writeTrace(area.home, [line("10:00:00")]);
  await sync();
  assert.deepEqual(await attributed(), { event: ["0001-export", null, "implementer"] });
  assert.deepEqual(area.events(), before);
});

test("a variant and the shared work are two units, each with its own usage", async () => {
  ccSession(area.home, [ccTurn("shared", at("09:00:00")), ccTurn("opus", at("10:30:00"))]);
  writeTrace(area.home, [line("10:00:00", { role: "specifier" }), line("11:00:00", { variant: "opus" })]);
  await sync();
  const db = await database();
  const keys = (await db.query("SELECT unit_key FROM usage_attributed ORDER BY ts")).map((row) => row.unit_key);
  assert.deepEqual(keys, ['["p", "0001-export", null]', '["p", "0001-export", "opus"]']);
});

test("a scenario prices each event it has a price for, and the sum over the rows of a price is that of all events",
  async () => {
    ccSession(area.home, [ccTurn("one", at("09:00:00")), ccTurn("two", at("10:30:00"))]);
    writeTrace(area.home, [line("10:00:00")]);
    await sync();
    const scenario = (message_id, scenario, cost_usd, priced_by = "table") =>
      ({ harness: "claude-code", session_id: "sess1", message_id, scenario, cost_usd, priced_by, cache_model: "none" });
    const db = await database({ scenarios: [
      scenario("one", "some", 2), scenario("one", "none", 0, "none"), scenario("two", "none", 0, "none"),
    ] });
    const sums = await db.query(`SELECT price, count(*) AS events, count(*) - count(cost_usd) AS unpriced,
      sum(cost_usd) AS cost, sum(tokens) AS tokens FROM usage_attributed_price GROUP BY price ORDER BY price`);
    const actual = area.events().reduce((sum, event) => sum + event.cost_usd, 0);
    // Postgres gives a count and a sum as text.
    assert.deepEqual(sums.map((row) => Object.fromEntries(Object.entries(row).map(([name, value]) =>
      [name, name === "price" || value === null ? value : Number(value)]))), [
      { price: "list price", events: 2, unpriced: 0, cost: actual, tokens: 220 },
      { price: "none", events: 2, unpriced: 2, cost: null, tokens: 220 },
      { price: "some", events: 2, unpriced: 1, cost: 2, tokens: 220 },
    ]);
  });
