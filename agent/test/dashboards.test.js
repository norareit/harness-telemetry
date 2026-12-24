// dashboards.test.js: the structure of the provisioned Grafana dashboards (feature 0017).
// The dashboards are hand-formatted JSON, so a structural test is the only guard against a panel
// that lost its filters or a release list that lost its order.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { sinkDatabase } from "./helpers.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const DASHBOARDS = join(HERE, "..", "..", "server", "grafana", "dashboards");
const load = (file) => JSON.parse(readFileSync(join(DASHBOARDS, file), "utf8"));
const usage = load("harness-usage.json");
const runs = load("harness-runs.json");

const panel = (dashboard, id) => dashboard.panels.find((candidate) => candidate.id === id);
const queries = (candidate) => candidate.targets.map((target) => target.rawSql);
const variable = (name) => runs.templating.list.find((candidate) => candidate.name === name);

test("harness-usage no longer holds the run and read panels, and keeps its other panels", () => {
  const titles = usage.panels.map((candidate) => candidate.title);
  for (const moved of [
    "Median input tokens of a run's first call, per week",
    "Median tokens of a whole run, per week",
    "Median cost of a whole run, per week",
    "Files read most",
  ]) {
    assert.ok(!titles.includes(moved), `${moved} is still on harness-usage`);
  }
  const ids = usage.panels.map((candidate) => candidate.id);
  assert.deepEqual(ids, [1, 2, 3, 4, 50, 10, 13, 11, 20, 21, 22, 23, 12, 30, 40, 41, 42, 43]);
});

test("harness-runs has the uid and the five panels", () => {
  assert.equal(runs.uid, "harness-runs");
  assert.deepEqual(
    runs.panels.map((candidate) => [candidate.id, candidate.type, candidate.title]),
    [
      [1, "timeseries", "Median input tokens of a run's first call, per week"],
      [2, "timeseries", "Median tokens of a whole run, per week"],
      [3, "timeseries", "Median cost of a whole run, per week"],
      [4, "timeseries", "Runs per week"],
      [5, "table", "Files read most"],
    ],
  );
});

test("the combination selector takes one value and the project selector many", () => {
  const combination = variable("combination");
  assert.equal(combination.type, "query");
  assert.equal(combination.multi, false);
  assert.equal(combination.includeAll, false);
  const project = variable("project");
  assert.equal(project.type, "query");
  assert.equal(project.multi, true);
  assert.equal(project.includeAll, true);
  assert.match(project.query, /usage_run/);
  assert.match(project.query, /usage_read/);
});

test("the combination selector lists the combinations with the most runs first, and only those with 3 runs", () => {
  const { query } = variable("combination");
  assert.doesNotMatch(query, /\bDISTINCT\b/i, "Postgres refuses DISTINCT with ORDER BY count(*)");
  assert.match(query, /GROUP BY 1\b/);
  assert.match(query, /HAVING count\(\*\) >= 3/);
  assert.match(query, /ORDER BY count\(\*\) DESC, 1\b/);
});

test("every target filters on the combination and on the projects", () => {
  for (const candidate of runs.panels) {
    for (const sql of queries(candidate)) {
      assert.ok(sql.includes("${combination:sqlstring}"), `panel ${candidate.id} lacks the combination filter`);
      assert.ok(sql.includes("IN ($project)"), `panel ${candidate.id} lacks the project filter`);
    }
  }
});

test("the charts draw one line per role, with every line named in a right-hand legend", () => {
  for (const id of [1, 2, 3, 4]) {
    const candidate = panel(runs, id);
    for (const sql of queries(candidate)) {
      assert.ok(sql.includes("COALESCE(role, '(no role)') AS metric"), `panel ${id} does not group by role`);
      assert.ok(!/harness \|\|[^,]*AS metric/.test(sql), `panel ${id} puts the harness in the metric`);
    }
    assert.equal(candidate.options.legend.placement, "right");
  }
});

test("the medians need 3 runs a week and the run count does not", () => {
  for (const id of [1, 2, 3]) {
    const candidate = panel(runs, id);
    for (const sql of queries(candidate)) {
      assert.ok(sql.includes("HAVING count(*) >= 3"), `panel ${id} lacks the minimum`);
    }
    assert.match(candidate.description, /fewer than 3 runs/);
  }
  for (const sql of queries(panel(runs, 4))) {
    assert.ok(sql.includes("count(*) AS value"));
    assert.ok(!sql.includes("HAVING"));
  }
});

test("the releases are one annotation on the three medians, with ordered versions and times", () => {
  assert.equal(runs.annotations.list.length, 1);
  const [annotation] = runs.annotations.list;
  assert.deepEqual(annotation.filter, { exclude: false, ids: [1, 2, 3] });
  const rows = [...annotation.target.rawSql.matchAll(/\('([^']*)',\s*'([^']*)'\)/g)];
  assert.ok(rows.length > 0, "the annotation holds no VALUES rows");
  for (const [, version, published] of rows) {
    assert.match(version, /^\d+\.\d+\.\d+$/);
    assert.match(published, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  }
  const times = rows.map((row) => row[2]);
  assert.deepEqual(times, [...times].sort());
});

test("the files table groups by path and shows no project", () => {
  const [sql] = queries(panel(runs, 5));
  assert.match(sql, /GROUP BY r\.path\n/);
  for (const column of ["reads", "tokens", "projects", "tokens_per_read"]) {
    assert.ok(sql.includes(` AS ${column}`), `the table lacks ${column}`);
  }
  assert.ok(!/ AS project\b/.test(sql));
});

// harness-units (unit 0022)

const units = () => load("harness-units.json");
const sqlOf = (dashboard, id) => queries(panel(dashboard, id))[0];

test("harness-units has its uid, its four tables and its four variables with their defaults", () => {
  const dashboard = units();
  assert.equal(dashboard.uid, "harness-units");
  assert.equal(dashboard.title, "Harness Units");
  assert.equal(dashboard.refresh, "");
  assert.deepEqual(dashboard.time, { from: "now-7d", to: "now" });
  assert.deepEqual(dashboard.panels.map((candidate) => [candidate.id, candidate.type]),
    [[1, "table"], [2, "table"], [3, "table"], [4, "table"]]);
  const list = Object.fromEntries(dashboard.templating.list.map((candidate) => [candidate.name, candidate]));
  assert.deepEqual(Object.keys(list), ["project", "role", "cost", "unit"]);
  for (const name of ["project", "role"]) {
    assert.equal(list[name].multi, true, name);
    assert.equal(list[name].includeAll, true, name);
    assert.deepEqual(list[name].current, { text: "All", value: "$__all" }, name);
  }
  assert.equal(list.role.allValue, "SELECT DISTINCT role FROM usage_label");
  assert.equal(list.cost.multi, false);
  assert.deepEqual(list.cost.current, { text: "list price", value: "list price" });
  assert.match(list.cost.query, /usage_scenario/);
  assert.equal(list.unit.multi, false);
  assert.equal(list.unit.includeAll, false);
  assert.match(list.unit.query, /__value/);
  for (const variable of Object.values(list)) assert.equal(variable.refresh, 1, variable.name);
});

test("harness-units: every table reads the selected price, and the roles and range narrow where they should", () => {
  const dashboard = units();
  for (const candidate of dashboard.panels) {
    for (const sql of queries(candidate)) {
      assert.ok(sql.includes("price = ${cost:sqlstring}"), `panel ${candidate.id} lacks the price`);
      assert.equal(sql.includes("IN ($role)"), candidate.id !== 4, `panel ${candidate.id} and the roles`);
    }
  }
  for (const id of [2, 3]) {
    assert.ok(!sqlOf(dashboard, id).includes("$__timeFilter"), `panel ${id} filters on the range`);
  }
  const first = sqlOf(dashboard, 1);
  assert.ok(first.includes("IN ($project)"));
  assert.equal(first.match(/\$__timeFilter/g).length, 1);
  assert.match(first, /HAVING bool_or\(\$__timeFilter\(ts\)\)/);
  const last = sqlOf(dashboard, 4);
  assert.ok(last.includes("$__timeFilter(ts)") && last.includes("IN ($project)"));
});

// Grafana's `sqlstring` puts a backslash before a double quote, and `unit_key` is JSON, so the key itself never
// matched.
test("harness-units: a unit is selected by a value that Grafana does not change", () => {
  const dashboard = units();
  const { query } = dashboard.templating.list.find((candidate) => candidate.name === "unit");
  assert.match(query, /^SELECT md5\(unit_key\) AS __value,/);
  const compared = (id) => [...sqlOf(dashboard, id).matchAll(/(\S+) = \$\{unit:sqlstring\}/g)].map((match) => match[1]);
  assert.deepEqual(compared(2), ["md5(unit_key)"]);
  // The subquery with the models and the start of a session, and the usage itself.
  assert.deepEqual(compared(3), ["md5(unit_key)", "md5(a.unit_key)"]);
});

test("harness-units: a cost without a price reads as no price, in every cost column", () => {
  for (const candidate of units().panels) {
    const columns = [...sqlOf(units(), candidate.id).matchAll(/AS "?((?:\w+ )?cost)"?/g)].map((match) => match[1]);
    assert.ok(columns.length > 0, `panel ${candidate.id} has no cost`);
    for (const column of columns) {
      const override = candidate.fieldConfig.overrides.find((entry) => entry.matcher.options === column);
      const properties = Object.fromEntries(override.properties.map((property) => [property.id, property.value]));
      assert.equal(properties.unit, "currencyUSD", `panel ${candidate.id} ${column}`);
      assert.deepEqual(properties.mappings,
        [{ type: "special", options: { match: "null", result: { text: "no price" } } }]);
    }
  }
});

// Order and totals (unit 0024)

const at = (time) => `2026-12-14T${time}.000Z`;

// The rows of the query of panel 2 for one unit, run on the schema's views. `events` are
// [role, harness, model, time of day].
async function rowsPerRole(events) {
  const db = await sinkDatabase(":memory:");
  db.function("md5", (value) => createHash("md5").update(value).digest("hex"));
  const insert = (table, row) => db.prepare(
    `INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${Object.keys(row).map(() => "?").join(", ")})`,
  ).run(...Object.values(row));
  const sessions = new Set();
  for (const [index, [role, harness, model, time]] of events.entries()) {
    const session = { harness, device: "d", home: "/h", session_id: `${role} ${harness}`, project: "p" };
    insert("usage_event", {
      ...session, message_id: String(index), ts: at(time), model, cost_usd: 1, input_tokens: 1, output_tokens: 0,
      reasoning_tokens: 0, cache_read_tokens: 0, cache_write_5m_tokens: 0, cache_write_1h_tokens: 0,
    });
    if (sessions.has(session.session_id)) continue;
    sessions.add(session.session_id);
    insert("usage_label", { ...session, label_key: session.session_id, ts: at("23:00:00"), unit: "0001-a", role });
  }
  const { unit_key } = db.prepare("SELECT unit_key FROM usage_attributed LIMIT 1").get();
  const sql = sqlOf(units(), 2)
    .replaceAll("${cost:sqlstring}", "'list price'")
    .replaceAll("${unit:sqlstring}", `'${createHash("md5").update(unit_key).digest("hex")}'`)
    .replaceAll("$role", "SELECT DISTINCT role FROM usage_label");
  const rows = db.prepare(sql).all();
  db.close();
  return rows;
}

test("harness-units: the rows per role, harness and model are ordered by when they began, then by name", async () => {
  const rows = await rowsPerRole([
    ["reviewer", "codex", "m2", "11:17:05"],
    ["architect", "claude", "m1", "13:08:56"],
    ["reviewer", "claude", "m1", "11:17:05"],
    ["verifier", "claude", "m1", "12:03:09"],
    ["planner", "claude", "m1", "11:17:05"],
    ["verifier", "claude", "m1", "10:42:31"],
    ["reviewer", "codex", "m1", "11:17:05"],
  ]);
  assert.deepEqual(Object.keys(rows[0]),
    ["role", "harness", "model", "started", "tokens", "cost", "events without price"]);
  assert.deepEqual(rows.map((row) => [row.role, row.harness, row.model, row.started]), [
    ["verifier", "claude", "m1", at("10:42:31")],
    ["planner", "claude", "m1", at("11:17:05")],
    ["reviewer", "claude", "m1", at("11:17:05")],
    ["reviewer", "codex", "m1", at("11:17:05")],
    ["reviewer", "codex", "m2", at("11:17:05")],
    ["architect", "claude", "m1", at("13:08:56")],
  ]);
  // SQLite emits the tied rows by name also without the later keys, so the rows above do not hold them.
  assert.match(sqlOf(units(), 2), /\nORDER BY started, role, harness, model$/);
});

test("harness-units: the panel per role says its order, and started is formatted as in the sessions", () => {
  const dashboard = units();
  assert.match(panel(dashboard, 2).description, /ordered by when their usage for the unit began, the oldest first/);
  for (const id of [2, 3]) {
    const overridden = panel(dashboard, id).fieldConfig.overrides.map((entry) => entry.matcher.options);
    assert.ok(!overridden.includes("started"), `panel ${id} overrides started`);
  }
});

test("harness-units: every table has a footer with the sums of its tokens, costs and events without price", () => {
  const own = ["tokens", "cost", "events without price"];
  const perProject = ["unit", "unattributed"].flatMap((part) => own.map((column) => `${part} ${column}`));
  const summed = { 1: own, 2: own, 3: own, 4: perProject };
  for (const candidate of units().panels) {
    assert.deepEqual(candidate.options.footer,
      { show: true, reducer: ["sum"], countRows: false, fields: summed[candidate.id] }, `panel ${candidate.id}`);
    const [sql] = queries(candidate);
    for (const column of summed[candidate.id]) {
      assert.match(sql, new RegExp(`AS "?${column}"?(,|\\n)`), `panel ${candidate.id} has no column ${column}`);
    }
  }
});

test("harness-units: every table has room for its rows and their total, and the panels do not overlap", () => {
  const { panels } = units();
  const rows = { 1: 8, 2: 14, 3: 14, 4: 6 };
  for (const candidate of panels) {
    // Grafana 11.4.0: a panel of height h is 38h - 8 pixels high. Its title, padding and border take 50, the header
    // and the footer of its table 36 each, and each row at the default height 36.
    const pixels = 38 * candidate.gridPos.h - 8 - 50 - 2 * 36;
    assert.ok(pixels >= 36 * rows[candidate.id], `panel ${candidate.id} shows fewer than ${rows[candidate.id]} rows`);
    assert.equal(candidate.options.cellHeight, undefined, `panel ${candidate.id}`);
  }
  assert.deepEqual(panels.map((candidate) => [candidate.id, candidate.gridPos]), [
    [1, { h: 11, w: 24, x: 0, y: 0 }],
    [2, { h: 17, w: 24, x: 0, y: 11 }],
    [3, { h: 17, w: 24, x: 0, y: 28 }],
    [4, { h: 10, w: 24, x: 0, y: 45 }],
  ]);
});
