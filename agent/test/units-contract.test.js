// units-contract.test.js: the document of `harness-usage units`, its query and its command (unit 0022, requirements
// 17 and 18).

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { inProcessArea, scratch } from "./helpers.js";
import { throwawayPostgres } from "./postgres.js";
import { createReferenceViews, referenceSet } from "./reference.js";

const area = inProcessArea();
after(area.cleanup);
const postgres = throwawayPostgres();
after(postgres.stop);

const { buildUnitsDocument } = await import("../src/units-contract.js");

const HERE = dirname(fileURLToPath(import.meta.url));
const SPEC = join(HERE, "..", "..", "changes", "0022-cost-per-unit-and-role", "spec.md");
const since = new Date("2026-12-01T00:00:00Z");

// A row of the query, as Postgres hands over sums and counts: texts.
const row = (over) => ({
  project: "example", unit: "0123-export-to-csv", variant: null, role: "reviewer", harness: "opencode",
  session_id: "ses_1", model: "gpt-6.2", price: "list price", tokens: "1840200", cost_usd: "2.620000",
  events_without_price: "0", started: new Date("2026-12-02T09:15:00Z"), ...over,
});

const exampleRows = [row(), row({ price: "all-on-one-model", cost_usd: "3.100000" })];

test("the document of the rows has the keys and the figures of the example in the spec", () => {
  const example = JSON.parse(readFileSync(SPEC, "utf8").match(/```json\n([\s\S]*?)```/)[1]);
  const document = buildUnitsDocument({ since, rows: exampleRows });
  assert.deepEqual(document, example);
  assert.deepEqual(Object.keys(document.units[0]), Object.keys(example.units[0]));
  assert.deepEqual(Object.keys(document.units[0].usage[0]), Object.keys(example.units[0].usage[0]));
});

test("the entries add up to the unit, at costs that do not add up in binary", () => {
  const rows = [row({ cost_usd: "0.100000", tokens: "1" }), row({ session_id: "ses_2", cost_usd: "0.200000",
    tokens: "2" })];
  const [unit] = buildUnitsDocument({ since, rows }).units;
  assert.equal(unit.cost_usd, 0.3);
  assert.equal(unit.tokens, 3);
  assert.equal(unit.usage.length, 2);
});

test("a scenario without any price is null with its count, and a partly priced one sums what it has", () => {
  const rows = [
    row(), row({ session_id: "ses_2" }),
    row({ price: "none", cost_usd: null, events_without_price: "3" }),
    row({ session_id: "ses_2", price: "none", cost_usd: null, events_without_price: "2" }),
    row({ price: "some", cost_usd: "1.000000", events_without_price: "1" }),
    row({ session_id: "ses_2", price: "some", cost_usd: null, events_without_price: "2" }),
  ];
  const [unit] = buildUnitsDocument({ since, rows }).units;
  assert.deepEqual(unit.scenarios, {
    none: { cost_usd: null, events_without_price: 5 }, some: { cost_usd: 1, events_without_price: 3 },
  });
  assert.deepEqual(unit.usage[1].scenarios.some, { cost_usd: null, events_without_price: 2 });
});

test("without a stored scenario the scenarios are empty", () => {
  const [unit] = buildUnitsDocument({ since, rows: [row()] }).units;
  assert.deepEqual(unit.scenarios, {});
  assert.deepEqual(unit.usage[0].scenarios, {});
});

test("units are ordered by project, unit and variant, the one without first, and entries by their start", () => {
  const rows = [
    row({ project: "b" }), row({ variant: "sol" }), row({ variant: "opus" }), row({ unit: "0001-a" }),
    row({ session_id: "ses_late", started: new Date("2026-12-03T00:00:00Z") }),
    row({ session_id: "ses_0", role: "planner" }), row({ session_id: "ses_0" }), row(),
  ];
  const document = buildUnitsDocument({ since, rows });
  assert.deepEqual(document.units.map((unit) => [unit.project, unit.unit, unit.variant]), [
    ["b", "0123-export-to-csv", null], ["example", "0001-a", null], ["example", "0123-export-to-csv", null],
    ["example", "0123-export-to-csv", "opus"], ["example", "0123-export-to-csv", "sol"],
  ]);
  const whole = document.units.find((unit) => unit.project === "example" && unit.variant === null &&
    unit.unit === "0123-export-to-csv");
  assert.deepEqual(whole.usage.map((entry) => [entry.session, entry.role]), [
    ["ses_0", "planner"], ["ses_0", "reviewer"], ["ses_1", "reviewer"], ["ses_late", "reviewer"],
  ]);
});

test("the query of unitsSince gives whole units, and leaves out one without usage since the time", async () => {
  const event = (message_id, ts, session_id) => ({
    harness: "claude-code", device: "d", session_id, message_id, ts, model: "m", project: "/x/example", home: "/h",
    input_tokens: 10, output_tokens: 0, reasoning_tokens: 0, cache_read_tokens: 0, cache_write_5m_tokens: 0,
    cache_write_1h_tokens: 0, cost_usd: 1, is_sidechain: false, billing: "free", priced_by: "table",
  });
  const label = (session_id, unit) => ({
    harness: "claude-code", device: "d", home: "/h", session_id, ts: "2026-12-31T00:00:00.000Z",
    project: "/x/example", unit, variant: null, role: "reviewer", logged_project: "/x/example",
  });
  const db = await postgres.database();
  await db.load({
    events: [
      event("old", "2026-11-01T00:00:00.000Z", "s1"), event("new", "2026-12-02T00:00:00.000Z", "s1"),
      event("gone", "2026-11-02T00:00:00.000Z", "s2"), event("loose", "2026-12-02T00:00:00.000Z", "s3"),
    ],
    labels: [label("s1", "0001-a"), label("s2", "0002-b")],
  });
  const sink = await db.sink();
  const document = buildUnitsDocument({ since, rows: await sink.unitsSince(since) });
  assert.deepEqual(document.units.map((unit) => [unit.project, unit.unit, unit.tokens, unit.cost_usd]),
    [["example", "0001-a", 20, 2]]);
  assert.equal(document.units[0].usage[0].started, "2026-11-01T00:00:00Z");
});

// The query of `unitsSince` as unit 0022 had it, over the views of then.
const REFERENCE_UNITS = `SELECT project, unit, variant, unit_role AS role, harness, session_id, model, price,
    sum(tokens) AS tokens, sum(cost_usd) AS cost_usd,
    count(*) - count(cost_usd) AS events_without_price, min(ts) AS started
  FROM reference_attributed_price
  WHERE unit_key IN (SELECT unit_key FROM reference_attributed WHERE unit_key IS NOT NULL AND ts >= $1)
  GROUP BY unit_key, project, unit, variant, unit_role, harness, session_id, model, price`;

test("the document of the stored attribution is the one of unit 0022's query", async () => {
  const db = await postgres.database();
  await createReferenceViews(db);
  await db.load(referenceSet);
  const sink = await db.sink();
  assert.ok(referenceSet.events.some((event) => event.model === null));
  for (const from of ["2026-12-01T00:00:00Z", "2026-12-02T13:30:00Z", "2026-12-03T00:00:00Z"]) {
    const time = new Date(from);
    assert.deepEqual(buildUnitsDocument({ since: time, rows: await sink.unitsSince(time) }),
      buildUnitsDocument({ since: time, rows: await db.query(REFERENCE_UNITS, [time]) }), from);
  }
});

test("units with the flag disabled refuses with status 1 whatever --since holds, and without a connection",
  (context) => {
    const sandbox = scratch();
    context.after(sandbox.cleanup);
    sandbox.writeConfig({ features: { units: false }, postgres: { dsn: "postgres://u:p@127.0.0.1:1/db" } });
    const refusals = [
      sandbox.run("units", "--since", "2026-11-01"), sandbox.run("units"), sandbox.run("units", "--since", "-bad"),
    ];
    for (const result of refusals) {
      assert.equal(result.code, 1);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, /features\.units/);
    }
    assert.equal(new Set(refusals.map((result) => result.stderr)).size, 1);
  });

test("units ends with status 2 for a missing and a bad time, and 1 where Postgres cannot be reached", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  sandbox.writeConfig({ features: { units: true }, postgres: { dsn: "postgres://u:p@127.0.0.1:1/db" } });
  assert.equal(sandbox.run("units").code, 2);
  assert.equal(sandbox.run("units", "--since", "2026-02-30").code, 2);
  const unreachable = sandbox.run("units", "--since", "2026-11-01");
  assert.equal(unreachable.code, 1);
  assert.equal(unreachable.stdout, "");
});
