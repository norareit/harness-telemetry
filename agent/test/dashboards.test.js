// dashboards.test.js: the structure of the provisioned Grafana dashboards (feature 0017).
// The dashboards are hand-formatted JSON, so a structural test is the only guard against a panel
// that lost its filters or a release list that lost its order.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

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
