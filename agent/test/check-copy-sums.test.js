// check-copy-sums.test.js: the script of unit 0029 that checks its requirements 1, 2, 3, 8 and 10 on a copy of the
// server's database.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as query from "../../changes/0029-faster-counterfactual-panels/check-copy-query.mjs";
import { event } from "./helpers.js";
import { throwawayPostgres } from "./postgres.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(ROOT, "changes", "0029-faster-counterfactual-panels", "check-copy.mjs");
const LOCAL = "postgres://u:p@localhost:5432/db";

const postgres = throwawayPostgres();
after(postgres.stop);
const scratch = mkdtempSync(join(tmpdir(), "harness-check-copy-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

test("the arguments of each mode", () => {
  assert.deepEqual(query.parseArguments(["panels", LOCAL, "/checkout", "/out"]),
    { mode: "panels", dsn: LOCAL, root: resolve("/checkout"), output: resolve("/out") });
  assert.deepEqual(query.parseArguments(["scenario", LOCAL, "/checkout"]),
    { mode: "scenario", dsn: LOCAL, root: resolve("/checkout") });
});

test("the arguments are refused for another mode, another count and another host", () => {
  for (const argv of [[], ["other", LOCAL, "/checkout"], ["panels", LOCAL, "/checkout"],
    ["scenario", LOCAL, "/checkout", "/out"]]) {
    assert.throws(() => query.parseArguments(argv), /usage/, argv.join(" "));
  }
  for (const dsn of ["postgres://u:p@server/db", `${LOCAL}?host=server`]) {
    assert.throws(() => query.parseArguments(["scenario", dsn, "/checkout"]), /localhost/, dsn);
  }
});

test("a query is filled once, with each value as it is", () => {
  const sql = "$__timeFilter(e.ts) $__timeFrom() $__timeTo() $__unixEpochFrom() $__unixEpochTo() " +
    "IN ($device) IN ($harness) IN ($model)";
  const selection = {
    from: "2026-12-01T00:00:00.500Z", to: "2026-12-02T00:00:00.000Z",
    devices: ["a$&", "$harness"], harnesses: ["b's"], models: ["$__timeTo()"],
  };
  assert.equal(query.filled(sql, selection),
    "e.ts BETWEEN '2026-12-01T00:00:00.500Z' AND '2026-12-02T00:00:00.000Z' '2026-12-01T00:00:00.500Z' " +
    "'2026-12-02T00:00:00.000Z' 1796083200 1796169600 IN ('a$&','$harness') IN ('b''s') IN ('$__timeTo()')");
});

test("the selections end at the newest event, and leave out a change of the clock that there is no usage on", () => {
  const newest = new Date("2026-12-20T10:30:00.000Z");
  const all = { devices: ["a", "b"], harnesses: ["c"], models: ["m"] };
  const one = { device: "a", harness: "c", model: "m" };
  const list = query.selections({ newest, all, one, clockChange: null });
  assert.deepEqual(list.map((selection) => selection.name), ["30 days", "24 hours", "one of each", "within hours"]);
  assert.deepEqual(list.slice(0, 3).map((selection) => selection.to), Array(3).fill(newest.toISOString()));
  assert.deepEqual(list[2].devices, ["a"]);
  const { from, to } = list[3];
  assert.ok(Date.parse(to) - Date.parse(from) > 24 * 3600000);
  for (const end of [from, to]) assert.notEqual(Date.parse(end) % 3600000, 0, end);
});

const run = (...args) => execFileSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });

test("both modes run against a database, and leave it as it was", async () => {
  const db = await postgres.database();
  const rows = ["2026-10-25T10:10:00Z", "2026-12-19T10:20:00Z", "2026-12-20T10:30:00Z"].map((ts, index) =>
    event({ message_id: `m${index}`, ts, billing: "local", priced_by: "table", cost_usd: 1, input_tokens: 5 }));
  await db.load({
    events: rows,
    scenarios: rows.map(({ harness, session_id, message_id }) =>
      ({ harness, session_id, message_id, scenario: "p/one", cost_usd: 2, cache_model: "full", priced_by: "table" })),
  });
  const dsn = db.dsn.replace("127.0.0.1", "localhost");
  const output = join(scratch, "result");
  const printed = run("panels", dsn, ROOT, output);
  // 5 selections of the 4 queries of the 3 panels.
  assert.equal(readdirSync(output).length, 20);
  assert.match(printed, /30 days, panel 42 A/);
  const result = JSON.parse(readFileSync(join(output, "30-days-panel-41-A.json"), "utf8"));
  assert.equal(result.columns[0][0], "scenario");
  assert.equal(result.rows.length, 1);

  const stored = () => db.query("SELECT * FROM usage_scenario_hour ORDER BY hour, scenario");
  const before = await stored();
  assert.match(run("scenario", dsn, ROOT), /1 batches, the slowest [\s\S]*the sums equal the join/);
  assert.deepEqual(await stored(), before);
});

// A database whose local events are mostly of a model that has no price under the scenario.
async function mostlyUnpriced({ priced }) {
  const db = await postgres.database();
  const local = (message_id, model) => event({
    message_id, model, ts: "2026-12-20T10:30:00Z", billing: "local", priced_by: "table", cost_usd: 1,
  });
  const rows = [local("a1", "unpriced"), local("a2", "unpriced"), local("b1", "priced")];
  await db.load({
    events: rows,
    scenarios: rows.map(({ harness, session_id, message_id, model }) => ({
      harness, session_id, message_id, scenario: "p/one", cost_usd: 2, cache_model: "full",
      priced_by: priced && model === "priced" ? "table" : "none",
    })),
  });
  return db.dsn.replace("127.0.0.1", "localhost");
}

test("selection 3 is one whose panels hold rows, and the script fails where there is none", async () => {
  const output = join(scratch, "unpriced");
  run("panels", await mostlyUnpriced({ priced: true }), ROOT, output);
  for (const name of ["40-B", "41-A", "42-A"]) {
    const result = JSON.parse(readFileSync(join(output, `one-of-each-panel-${name}.json`), "utf8"));
    assert.ok(result.rows.length > 0, `panel ${name} is empty`);
  }
  const dsn = await mostlyUnpriced({ priced: false });
  assert.throws(() => run("panels", dsn, ROOT, join(scratch, "none")), /no local usage with a priced scenario/);
});

test("the scenario mode refuses a name that is taken, and keeps its rows", async () => {
  const db = await postgres.database();
  const row = event({ billing: "local", priced_by: "table", cost_usd: 1 });
  const { harness, session_id, message_id } = row;
  await db.load({
    events: [row],
    scenarios: [{
      harness, session_id, message_id, scenario: "check-copy/new", cost_usd: 2, cache_model: "full",
      priced_by: "table",
    }],
  });
  assert.throws(() => run("scenario", db.dsn.replace("127.0.0.1", "localhost"), ROOT), /is stored already/);
  assert.equal((await db.query("SELECT cost_usd FROM usage_scenario"))[0].cost_usd, "2.000000");
});

test("the rows a plan reads of a table count those its filters removed, in every loop", () => {
  const scan = (table, rows, loops, removed) => ({
    "Relation Name": table, "Actual Rows": rows, "Actual Loops": loops, "Rows Removed by Filter": removed,
  });
  const plan = { Plans: [scan("a", 2, 4, 3), scan("b", 7, 1), { Plans: [scan("a", 1, 2)] }] };
  assert.equal(query.rowsRead(plan, "a"), 22);
  assert.equal(query.rowsRead(plan, "none"), 0);
});
