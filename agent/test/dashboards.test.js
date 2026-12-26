// dashboards.test.js: the structure of the provisioned Grafana dashboards (feature 0017).
// The dashboards are hand-formatted JSON, so a structural test is the only guard against a panel
// that lost its filters or a release list that lost its order.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { filled } from "../../changes/0027-slow-unit-queries/check-copy-query.mjs";
import * as copy from "../../changes/0029-faster-counterfactual-panels/check-copy-query.mjs";
import { throwawayPostgres } from "./postgres.js";
import { createReferenceViews, referenceSet } from "./reference.js";

const postgres = throwawayPostgres();
after(postgres.stop);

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
  assert.deepEqual(ids, [1, 2, 3, 4, 50, 10, 13, 11, 20, 21, 22, 23, 12, 30]);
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
  // The units are chosen, by the range, before the price of any scenario is read.
  assert.match(first, /^WITH usage AS MATERIALIZED \(/);
  assert.ok(first.indexOf("$__timeFilter") < first.indexOf("usage_scenario"), "panel 1 prices before it chooses");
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
  const db = await postgres.database();
  const insert = (table, row) => {
    const places = Object.keys(row).map((_, index) => `$${index + 1}`);
    return db.query(`INSERT INTO ${table} (${Object.keys(row).join(", ")}) VALUES (${places})`, Object.values(row));
  };
  const sessions = new Set();
  for (const [index, [role, harness, model, time]] of events.entries()) {
    const session = { harness, device: "d", home: "/h", session_id: `${role} ${harness}`, project: "p" };
    await insert("usage_event", {
      ...session, message_id: String(index), ts: at(time), model, cost_usd: 1, input_tokens: 1,
    });
    if (sessions.has(session.session_id)) continue;
    sessions.add(session.session_id);
    const label = { label_key: session.session_id, ts: at("23:00:00"), unit: "0001-a", role };
    await insert("usage_label", { ...session, ...label });
  }
  const [{ unit_key }] = await db.query("SELECT unit_key FROM usage_attributed LIMIT 1");
  const sql = sqlOf(units(), 2)
    .replaceAll("${cost:sqlstring}", "'list price'")
    .replaceAll("${unit:sqlstring}", `'${createHash("md5").update(unit_key).digest("hex")}'`)
    .replaceAll("$role", "SELECT DISTINCT role FROM usage_label");
  return db.query(sql);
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
  assert.deepEqual(rows.map((row) => [row.role, row.harness, row.model, row.started.toISOString()]), [
    ["verifier", "claude", "m1", at("10:42:31")],
    ["planner", "claude", "m1", at("11:17:05")],
    ["reviewer", "claude", "m1", at("11:17:05")],
    ["reviewer", "codex", "m1", at("11:17:05")],
    ["reviewer", "codex", "m2", at("11:17:05")],
    ["architect", "claude", "m1", at("13:08:56")],
  ]);
  // A database may emit the tied rows by name also without the later keys, so the rows above do not hold them.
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

// The queries on the stored attribution (unit 0027)

// Panel 1 as unit 0022 had it, over the views of then.
const REFERENCE_UNITS = `SELECT project, unit, COALESCE(variant, '(none)') AS variant,
    count(DISTINCT (harness, session_id)) AS sessions, sum(tokens) AS tokens, sum(cost_usd) AS cost,
    count(*) - count(cost_usd) AS "events without price"
  FROM reference_attributed_price
  WHERE price = \${cost:sqlstring} AND unit_key IS NOT NULL AND project IN ($project) AND unit_role IN ($role)
  GROUP BY unit_key, project, unit, variant
  HAVING bool_or($__timeFilter(ts))
  ORDER BY max(ts) DESC, unit_key`;

// The query as Grafana would send it, over a range that leaves out part of the usage of a unit.
const sent = (sql, { cost, role, unit = "" }) => filled(sql, {
  from: "2026-12-02T10:00:00Z", to: "2026-12-02T10:45:00Z", project: "'alpha', 'beta'", cost, role, unit,
});

test("harness-units: every selector and panel runs, and panel 1 gives what it gave", async () => {
  const db = await postgres.database();
  await createReferenceViews(db);
  await db.load(referenceSet);
  const dashboard = units();
  const { templating: { list } } = dashboard;
  const selector = async (name, variables) => db.query(sent(list.find((one) => one.name === name).query, variables));
  const everyRole = "SELECT DISTINCT role FROM usage_label";
  assert.deepEqual((await selector("cost", { role: everyRole })).map((row) => row.name),
    ["list price", "p/other", "p/some"]);
  for (const name of ["project", "role"]) assert.ok((await selector(name, { role: everyRole })).length > 0, name);
  const [{ __value: unit }] = await selector("unit", { role: everyRole });
  for (const cost of ["list price", "p/some"]) {
    for (const role of [everyRole, "'specifier'"]) {
      const variables = { cost, role, unit };
      const first = await db.query(sent(sqlOf(dashboard, 1), variables));
      assert.ok(first.length > 0, `${cost}, ${role}`);
      assert.deepEqual(first, await db.query(sent(REFERENCE_UNITS, variables)), `${cost}, ${role}`);
      for (const id of [2, 3, 4]) await db.query(sent(sqlOf(dashboard, id), variables));
    }
  }
});

// harness-counterfactuals (unit 0031)

const counterfactuals = () => load("harness-counterfactuals.json");
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

test("harness-counterfactuals has its uid and title, the last 30 days in the browser's time, and no refresh", () => {
  const dashboard = counterfactuals();
  assert.equal(dashboard.uid, "harness-counterfactuals");
  assert.equal(dashboard.title, "Harness Counterfactuals");
  assert.deepEqual(dashboard.time, { from: "now-30d", to: "now" });
  assert.equal(dashboard.timezone, "browser");
  assert.equal(dashboard.refresh, "");
});

test("harness-counterfactuals holds panels 40 to 43 in their order, each in its place", () => {
  assert.deepEqual(counterfactuals().panels.map((candidate) => [candidate.id, candidate.gridPos]), [
    [40, { h: 10, w: 24, x: 0, y: 0 }],
    [41, { h: 9, w: 12, x: 0, y: 10 }],
    [42, { h: 9, w: 12, x: 12, y: 10 }],
    [43, { h: 8, w: 24, x: 0, y: 19 }],
  ]);
});

// Panels 40, 41, 42 and 43 of harness-usage without their places, as they were before they moved.
const MOVED_PANELS = "8d86b375e310097f1063bfbc3a9aaa2e675be4c858d0a421cc5896a587a45db6";

test("harness-counterfactuals holds the panels as they were on harness-usage, but for their places", () => {
  const unplaced = counterfactuals().panels.map(({ gridPos, ...rest }) => rest);
  assert.equal(digest(unplaced), MOVED_PANELS);
});

function assertFiltersOnSelectors(sql, id) {
  for (const name of ["device", "harness", "model"]) {
    assert.ok(sql.includes(`IN ($${name})`), `panel ${id} lacks the ${name} filter`);
  }
}

test("harness-counterfactuals has the selectors of harness-usage, and every query filters on them", () => {
  const dashboard = counterfactuals();
  assert.deepEqual(dashboard.templating, usage.templating);
  for (const candidate of dashboard.panels) {
    for (const sql of queries(candidate)) assertFiltersOnSelectors(sql, candidate.id);
  }
});

// The counterfactual panels on the sums (unit 0029)

const JOIN = `FROM usage_event e
  JOIN usage_scenario s ON s.harness = e.harness AND s.session_id = e.session_id AND s.message_id = e.message_id`;
const FILTERS = "e.device IN ($device) AND e.harness IN ($harness) AND COALESCE(e.model, '(unknown)') IN ($model)";

// The queries of panels 40 (its scenarios), 41 and 42 as they were before the sums.
const BEFORE = {
  40: `SELECT GREATEST(date_trunc(CASE WHEN $__unixEpochTo() - $__unixEpochFrom() <= 86400 THEN 'hour' ELSE 'day' END,
      e.ts, 'Europe/Brussels'), to_timestamp($__unixEpochFrom())) AS time,
      s.scenario || ' [' || s.cache_model || ']' AS metric, SUM(s.cost_usd) AS value
    ${JOIN}
    WHERE $__timeFilter(e.ts) AND s.priced_by <> 'none' AND ${FILTERS}
    GROUP BY 1, 2 ORDER BY 1`,
  41: `SELECT s.scenario, s.cache_model, e.device, count(*) AS responses,
      sum(e.input_tokens + e.output_tokens + e.reasoning_tokens) AS tokens, sum(s.cost_usd) AS would_have_cost_usd
    ${JOIN}
    WHERE e.billing = 'local' AND s.priced_by <> 'none' AND ${FILTERS}
    GROUP BY 1, 2, 3
    ORDER BY would_have_cost_usd ASC`,
  42: `SELECT DISTINCT ON (project) regexp_replace(project, '^.*/', '') AS project, scenario, cache_model,
      actual_cost_usd, scenario_cost_usd, delta_usd
    FROM (
      SELECT COALESCE(e.project, '(unknown)') AS project, s.scenario, s.cache_model, sum(e.cost_usd) AS actual_cost_usd,
        sum(s.cost_usd) AS scenario_cost_usd, sum(s.cost_usd) - sum(e.cost_usd) AS delta_usd
      ${JOIN}
      WHERE s.priced_by <> 'none' AND ${FILTERS}
      GROUP BY 1, 2, 3
    ) p
    ORDER BY project, scenario_cost_usd ASC`,
};
// What each panel orders its rows by.
const ORDERED_BY = { 40: "time", 41: "would_have_cost_usd", 42: "project" };

const scenarioQuery = (id) => queries(panel(counterfactuals(), id)).at(-1);

// An event every 17 minutes over the two months that hold the change of the clock of 2026-10-25, each with two
// scenario rows, some of them without a price.
const SPREAD = `
  INSERT INTO usage_event (harness, device, session_id, message_id, ts, model, project, billing, cost_usd,
    input_tokens, output_tokens, reasoning_tokens)
  SELECT (ARRAY['claude-code', 'codex'])[1 + n % 2], (ARRAY['d1', 'd2'])[1 + n / 3 % 2], 's' || n / 100, 'm' || n,
    timestamptz '2026-10-20T00:00:00.250Z' + n * interval '17 minutes',
    (ARRAY['m1', 'm2', NULL])[1 + n % 3], (ARRAY['/x/alpha', '/x/beta', NULL])[1 + n / 7 % 3],
    (ARRAY['local', 'api', 'free'])[1 + n / 5 % 3], n % 97 * 0.000113, n, n % 11, n % 5
  FROM generate_series(0, 5200) n;
  INSERT INTO usage_scenario (harness, session_id, message_id, scenario, cost_usd, cache_model, priced_by)
  SELECT harness, session_id, message_id, scenario,
    input_tokens % 89 * factor * 0.000101, named.cache_model,
    CASE WHEN input_tokens % 13 = 0 THEN 'none' ELSE 'table' END
  FROM usage_event
  CROSS JOIN (VALUES ('p/one', 'full', 1), ('p/two', 'read-only', 3)) AS named (scenario, cache_model, factor);
  ANALYZE;`;

const EVERY = {
  devices: ["d1", "d2"], harnesses: ["claude-code", "codex"], models: ["m1", "m2", "(unknown)"],
};

async function spread() {
  const db = await postgres.database();
  await db.query(SPREAD);
  return db;
}

async function selected(db) {
  const [{ newest }] = await db.query("SELECT max(ts) AS newest FROM usage_event");
  const clockChange = { from: "2026-10-23T22:30:00.000Z", to: "2026-10-26T21:30:00.000Z" };
  return copy.selections({ newest, all: EVERY, one: { device: "d1", harness: "codex", model: "m2" }, clockChange });
}

const range = (name, from, to) => ({ name, from, to, ...EVERY });

async function assertAsBefore(client, selection) {
  for (const id of [40, 41, 42]) {
    const run = async (sql) => {
      const { fields, rows } = await client.query(copy.filled(sql, selection));
      return {
        columns: fields.map((field) => [field.name, field.dataTypeID]),
        order: rows.map((row) => String(row[ORDERED_BY[id]])),
        rows: rows.map((row) => JSON.stringify(row)).sort(),
      };
    };
    const before = await run(BEFORE[id]);
    assert.ok(before.rows.length > 0, `panel ${id}, ${selection.name}: nothing to compare`);
    assert.deepEqual(await run(scenarioQuery(id)), before, `panel ${id}, ${selection.name}`);
  }
}

test("panels 40, 41 and 42 give what they gave over the join", async () => {
  const db = await spread();
  const client = await db.connect();
  const [first, last] = (await db.query(
    "SELECT ts FROM usage_event WHERE message_id IN ('m3000', 'm3200') ORDER BY ts"))
    .map((row) => row.ts.toISOString());
  const ranges = [
    ...await selected(db),
    range("within one hour", "2026-11-05T10:01:00.000Z", "2026-11-05T10:59:00.000Z"),
    range("on the hour", "2026-11-05T10:00:00.000Z", "2026-11-08T10:00:00.000Z"),
    range("an event at each end", first, last),
  ];
  for (const selection of ranges) await assertAsBefore(client, selection);
  await client.query("SET TIME ZONE 'Asia/Kolkata'");
  for (const selection of ranges) await assertAsBefore(client, selection);
});

test("panel 40 gives its first bucket the start of the range in whole seconds", async () => {
  const db = await spread();
  for (const hours of [20, 80]) {
    const from = "2026-11-05T10:05:00.750Z";
    const to = new Date(Date.parse(from) + hours * 3600000).toISOString();
    const [first] = await db.query(copy.filled(scenarioQuery(40), range("", from, to)));
    assert.equal(first.time.toISOString(), "2026-11-05T10:05:00.000Z", `${hours} hours`);
  }
});

test("panels 41 and 42 read no events or scenario rows, panel 40 only those of the hours its ends cut", async () => {
  const db = await spread();
  const client = await db.connect();
  await client.query("SET enable_seqscan = off");
  const planOf = async (id, selection) => {
    const sql = `EXPLAIN (ANALYZE, FORMAT JSON) ${copy.filled(scenarioQuery(id), selection)}`;
    const [{ "QUERY PLAN": [{ Plan }] }] = (await client.query(sql)).rows;
    return Plan;
  };
  const relations = (plan) => copy.nodesOf(plan).map((node) => node["Relation Name"]).filter(Boolean);
  const selection = range("cut", "2026-11-05T10:20:00.000Z", "2026-11-20T15:40:00.000Z");

  for (const id of [41, 42]) {
    assert.deepEqual([...new Set(relations(await planOf(id, selection)))], ["usage_scenario_hour"], `panel ${id}`);
  }
  const [{ cut }] = await db.query(`SELECT count(*)::int AS cut FROM usage_event
    WHERE (ts >= '2026-11-05T10:20:00Z' AND ts < '2026-11-05T11:00:00Z')
       OR (ts >= '2026-11-20T15:00:00Z' AND ts <= '2026-11-20T15:40:00Z')`);
  assert.ok(cut > 0, "the cut hours hold nothing");
  const plan = await planOf(40, selection);
  assert.equal(copy.rowsRead(plan, "usage_event"), cut);
  assert.ok(copy.rowsRead(plan, "usage_scenario") <= 2 * cut, `${copy.rowsRead(plan, "usage_scenario")} scenario rows`);
});

// 10,000 events in the first hour that the range cuts, of 100 models, so that a plan made at the planner's default
// settings has to choose between looking up their scenario rows and reading the whole table.
const DENSE = `
  INSERT INTO usage_event (harness, device, session_id, message_id, ts, model, billing, cost_usd)
  SELECT 'codex', 'd1', 'dense', 'dense' || n, timestamptz '2026-11-05T10:30:00Z' + n * interval '1 millisecond',
    'model' || n % 100, 'api', 1
  FROM generate_series(1, 10000) n;
  ANALYZE;
  INSERT INTO usage_scenario (harness, session_id, message_id, scenario, cost_usd, priced_by)
  SELECT harness, session_id, message_id, scenario, 1, 'table'
  FROM usage_event CROSS JOIN (VALUES ('p/one'), ('p/two'), ('p/three')) AS named (scenario)
  WHERE session_id = 'dense';
  INSERT INTO usage_event (harness, device, session_id, message_id, ts, billing)
  SELECT 'codex', 'd1', 'rest', 'rest' || n, timestamptz '2026-12-01T00:00:00Z' + n * interval '10 seconds', 'api'
  FROM generate_series(1, 140000) n;
  ANALYZE;
  INSERT INTO usage_scenario (harness, session_id, message_id, scenario, cost_usd, priced_by)
  SELECT harness, session_id, message_id, scenario, 1, 'table'
  FROM usage_event CROSS JOIN (VALUES ('p/one'), ('p/two'), ('p/three')) AS named (scenario)
  WHERE session_id = 'rest';
  ANALYZE;`;

test("panel 40 reads only the scenario rows of a dense cut hour, at the planner's default settings", async () => {
  const db = await postgres.database();
  await db.query(DENSE);
  const selection = {
    ...range("dense", "2026-11-05T10:20:00.000Z", "2026-11-20T15:40:00.000Z"),
    models: Array.from({ length: 100 }, (_, index) => `model${index}`),
  };
  const [{ "QUERY PLAN": [{ Plan }] }] = await db.query(
    `EXPLAIN (ANALYZE, FORMAT JSON) ${copy.filled(scenarioQuery(40), selection)}`);
  assert.equal(copy.rowsRead(Plan, "usage_scenario"), 30000);
  assert.equal(copy.rowsRead(Plan, "usage_event"), 10000);
});

// All of harness-usage as it was before panels 40 to 43 moved to harness-counterfactuals (unit 0031), without them.
const USAGE_WITHOUT_MOVED = "20b8177bec9e334a05223bf46362aa0f9b1df8c5124cceaf7d06659a95fc56be";

test("harness-usage is unchanged but for the four panels that moved", () => {
  assert.equal(digest(usage), USAGE_WITHOUT_MOVED);
});
