// The sums of the scenarios against the join they are kept from (unit 0029), and what the views of unit 0022 gave
// (unit 0027, requirement 3): the two views of migration 006, which stays as it is, created beside those of the schema
// under other names, and one set of events, labels and scenarios to compare on.

import assert from "node:assert/strict";
import { event } from "./helpers.js";
import { migration } from "./postgres.js";

const COLUMNS = "hour, device, harness, model, project, billing, scenario, cache_model";
const ORDER = "ORDER BY 1, 2, 3, 4, 5, 6, 7, 8";
// Written out here and not by the functions of the schema, which this checks.
export const JOINED = `SELECT date_trunc('hour', e.ts, 'UTC') AS hour, e.device, e.harness, e.model, e.project, e.billing,
    s.scenario, s.cache_model, count(*) AS responses,
    sum(e.input_tokens + e.output_tokens + e.reasoning_tokens) AS tokens,
    sum(e.cost_usd) AS actual_cost_usd, sum(s.cost_usd) AS scenario_cost_usd
  FROM usage_event e
  JOIN usage_scenario s ON s.harness = e.harness AND s.session_id = e.session_id AND s.message_id = e.message_id
  WHERE s.priced_by <> 'none'
  GROUP BY 1, 2, 3, 4, 5, 6, 7, 8 ${ORDER}`;
export const SUMS = `SELECT ${COLUMNS}, responses, tokens, actual_cost_usd, scenario_cost_usd
  FROM usage_scenario_hour ${ORDER}`;

/** That the stored sums of the scenarios are those of the join of the events with their scenarios. */
export async function assertSumsEqualJoin(db, context = "") {
  assert.deepEqual(await db.query(SUMS), await db.query(JOINED), context);
}

const VIEWS = ["usage_attributed", "usage_attributed_price"];

export async function createReferenceViews(db) {
  const sql = migration("006-add-unit-labels.sql");
  for (const name of VIEWS) {
    const view = sql.match(new RegExp(`CREATE OR REPLACE VIEW ${name} AS\\n[\\s\\S]*?;\\n`))?.[0];
    if (!view) throw new Error(`migration 006 has no view ${name}`);
    await db.query(view.replaceAll("usage_attributed", "reference_attributed"));
  }
}

// Takes a database back to the form before migration 008: the schema without what unit 0029 added.
export async function beforeMigration008(db) {
  await db.query(`
    DROP TRIGGER IF EXISTS usage_scenario_lock ON usage_scenario;
    DROP TRIGGER IF EXISTS usage_event_delete_lock ON usage_event;
    DROP FUNCTION IF EXISTS usage_scenario_hour_of_scenarios(), usage_scenario_hour_of_events(),
      usage_event_delete_scenarios(), usage_scenario_hour_truncate(), usage_scenario_hour_guard() CASCADE;
    DROP FUNCTION IF EXISTS usage_scenario_hour_add(usage_scenario_hour[]);
    DROP FUNCTION IF EXISTS usage_scenario_hour_part(integer, usage_event, usage_scenario);
    DROP TABLE IF EXISTS usage_scenario_hour;`);
}

// Takes a database back to the form before migration 007: the schema without what unit 0027 added, with the views of
// migration 006.
export async function beforeMigration007(db) {
  // First, since dropping `usage_attribution_lock` below would take two triggers of unit 0029 along.
  await beforeMigration008(db);
  await db.query(`
    DROP VIEW usage_attributed_price, usage_attributed, usage_scenario_name;
    DROP FUNCTION usage_attribution_lock(), usage_event_attribute(), usage_label_attribute() CASCADE;
    DROP FUNCTION usage_event_label(text, text, text, text, text, timestamptz);
    DROP INDEX usage_event_label_idx;
    ALTER TABLE usage_event DROP COLUMN label_key;`);
  await db.query(migration("006-add-unit-labels.sql"));
}

const at = (time) => `2026-12-02T${time}:00.000Z`;

// The session `s1` of one device, home and project, over which the other rows lay their differences.
const own = { harness: "claude-code", device: "d1", home: "/h1", session_id: "s1", project: "/x/alpha" };

const usage = (message_id, time, over = {}) => event({
  ...own, message_id, ts: at(time), input_tokens: 100, output_tokens: 10, cost_usd: 1, billing: "free",
  priced_by: "table", ...over,
});

const label = (time, over = {}) => ({
  ...own, ts: at(time), unit: "0001-a", variant: null, role: "implementer", logged_project: "/x/alpha", ...over,
});

const elsewhere = { project: "/x/beta" };
const otherHome = { home: "/h2" };
const otherDevice = { device: "d2" };
const unlabelled = { harness: "codex", session_id: "s2" };
const reviewed = { harness: "opencode", session_id: "s3" };

const events = [
  usage("before-first", "09:00"),
  usage("at-a-label", "10:00"),
  usage("between", "10:30"),
  usage("at-the-tie", "11:00"),
  usage("in-the-variant", "11:30"),
  usage("after-last", "13:00"),
  usage("other-project", "10:40", elsewhere),
  usage("other-home", "10:40", otherHome),
  usage("other-device", "10:40", otherDevice),
  usage("no-home", "10:40", { home: null }),
  usage("no-project", "10:40", { project: null }),
  usage("no-labels", "10:00", unlabelled),
  usage("reviewed", "14:00", reviewed),
  usage("no-model", "14:30", { ...reviewed, model: null }),
];

const labels = [
  label("10:00", { role: "specifier" }),
  label("11:00", { role: "planner" }),
  label("11:00", { unit: "0002-b", role: "reviewer" }),
  label("12:00", { variant: "opus" }),
  label("10:50", { ...elsewhere, unit: "0009-other", logged_project: "/x/beta" }),
  label("10:50", { ...otherHome, unit: "0003-home" }),
  label("10:50", { ...otherDevice, unit: "0004-device" }),
  label("15:00", { ...reviewed, role: "reviewer" }),
];

const scenario = (message_id, name, cost_usd, over = {}) => ({
  ...own, message_id, scenario: name, cost_usd, cache_model: "none", priced_by: "table", ...over,
});

const scenarios = [
  scenario("before-first", "p/some", 2),
  scenario("at-a-label", "p/some", 3),
  scenario("at-a-label", "p/other", 4),
  scenario("between", "p/some", 0, { priced_by: "none" }),
  scenario("reviewed", "p/other", 5, reviewed),
  scenario("no-labels", "p/some", 6, unlabelled),
];

export const referenceSet = { events, labels, scenarios };

// The label of each event as it is stored, by the columns the views of unit 0022 show of it.
export const STORED = `SELECT e.harness, e.session_id, e.message_id, label.unit, label.variant, label.role AS unit_role
  FROM usage_event e LEFT JOIN usage_label label ON label.label_key = e.label_key
  ORDER BY e.harness, e.session_id, e.message_id`;

export const COMPUTED = `SELECT harness, session_id, message_id, unit, variant, unit_role FROM reference_attributed
  ORDER BY harness, session_id, message_id`;
