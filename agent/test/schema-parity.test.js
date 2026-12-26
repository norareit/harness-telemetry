// schema-parity.test.js — the Postgres DDL must match what the sink writes (§6).
// Textual parse: a divergence here is exactly the class of bug that shipped
// every scenario row with priced_at = NULL.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { FIELD_ORDER, LABEL_FIELD_ORDER, READ_FIELD_ORDER } from "../src/record.js";
import { SCENARIO_COLUMNS, UPDATE_READ_SET, UPDATE_SET } from "../src/sink-postgres.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PG = join(HERE, "..", "..", "server", "postgres");
const schema = readFileSync(join(PG, "init", "01-schema.sql"), "utf8");

/** Column names declared in a CREATE TABLE block, up to its PRIMARY KEY line. */
function columnsOf(sql, tableName) {
  const start = sql.indexOf(`CREATE TABLE IF NOT EXISTS ${tableName} (`);
  assert.notEqual(start, -1, `table ${tableName} not found`);
  const body = sql.slice(start);
  const block = body.slice(0, body.indexOf("PRIMARY KEY"));
  const cols = [];
  for (const raw of block.split("\n").slice(1)) {
    const line = raw.split("--")[0].trim();
    if (!line) continue;
    const first = line.split(/[\s(]/)[0].replace(/,$/, "");
    if (!first || /^(CONSTRAINT|FOREIGN|CHECK|PRIMARY|UNIQUE)$/i.test(first)) continue;
    cols.push(first);
  }
  return cols;
}

const setEq = (a, b) => assert.deepEqual([...new Set(a)].sort(), [...new Set(b)].sort());

// `label_key` is kept by the triggers of Postgres (unit 0027), and the sink does not write it.
const added = (sql) => [...sql.matchAll(/ADD COLUMN IF NOT EXISTS\s+(\w+)/g)].map((match) => match[1]);

test("usage_event columns == FIELD_ORDER ∪ {synced_at, label_key}", () => {
  setEq([...columnsOf(schema, "usage_event"), ...added(schema)], [...FIELD_ORDER, "synced_at", "label_key"]);
});

test("usage_scenario columns == SCENARIO_COLUMNS ∪ {synced_at}", () => {
  setEq(columnsOf(schema, "usage_scenario"), [...SCENARIO_COLUMNS, "synced_at"]);
});

test("every column the migrations add exists in the fresh-install schema", () => {
  const present = new Set(
    [...columnsOf(schema, "usage_event"), ...columnsOf(schema, "usage_scenario"), ...added(schema)]);
  const migrations = [
    "001-add-rates.sql", "002-add-priced-at.sql", "003-add-run-and-role.sql", "006-add-unit-labels.sql",
    "007-store-attribution.sql",
  ];
  for (const file of migrations) {
    const sql = readFileSync(join(PG, "migrations", file), "utf8");
    for (const column of added(sql)) {
      assert.ok(present.has(column), `${file} adds ${column} but 01-schema.sql lacks it`);
    }
  }
});

test("UPDATE_SET updates every non-PK FIELD_ORDER column and no PK column", () => {
  const updated = [...UPDATE_SET.matchAll(/(\w+)\s*=\s*EXCLUDED/g)].map((match) => match[1]);
  const expected = FIELD_ORDER.filter((c) => !["harness", "session_id", "message_id"].includes(c));
  setEq(updated, expected);
});

test("the usage_run view of migration 005 is the one of the fresh-install schema", () => {
  const definition = /CREATE OR REPLACE VIEW usage_run AS[\s\S]*?\) totals USING \(harness, session_id, run\);/;
  const view = (sql) => sql.match(definition)?.[0];
  const fresh = view(schema);
  assert.ok(fresh, "01-schema.sql has no usage_run view");
  assert.equal(view(readFileSync(join(PG, "migrations", "005-add-run-model.sql"), "utf8")), fresh);
  assert.match(fresh, /first\.model AS model\s+FROM/, "model is not the last column of the view");
});

test("usage_read columns == READ_FIELD_ORDER ∪ {synced_at}, in the schema and in migration 004", () => {
  setEq(columnsOf(schema, "usage_read"), [...READ_FIELD_ORDER, "synced_at"]);
  const migration = readFileSync(join(PG, "migrations", "004-add-reads.sql"), "utf8");
  setEq(columnsOf(migration, "usage_read"), [...READ_FIELD_ORDER, "synced_at"]);
});

test("UPDATE_READ_SET updates every non-key READ_FIELD_ORDER column", () => {
  const updated = [...UPDATE_READ_SET.matchAll(/(\w+)\s*=\s*EXCLUDED/g)].map((match) => match[1]);
  setEq(updated, READ_FIELD_ORDER.filter((column) => !["harness", "session_id", "call_id"].includes(column)));
});

const migration006 = () => readFileSync(join(PG, "migrations", "006-add-unit-labels.sql"), "utf8");

test("usage_label columns == LABEL_FIELD_ORDER ∪ {label_key, synced_at}, in the schema and in migration 006", () => {
  const expected = ["label_key", ...LABEL_FIELD_ORDER, "synced_at"];
  setEq(columnsOf(schema, "usage_label"), expected);
  setEq(columnsOf(migration006(), "usage_label"), expected);
});

test("the views, functions and triggers of attribution are the same text in the schema and in migration 007", () => {
  const sql = readFileSync(join(PG, "migrations", "007-store-attribution.sql"), "utf8");
  const definitions = [
    ...["usage_scenario_name", "usage_attributed", "usage_attributed_price"].map((name) =>
      new RegExp(`CREATE OR REPLACE VIEW ${name} AS\\n[\\s\\S]*?;\\n`)),
    ...["usage_event_label", "usage_attribution_lock", "usage_event_attribute", "usage_label_attribute"].map((name) =>
      new RegExp(`CREATE OR REPLACE FUNCTION ${name}\\([\\s\\S]*?\\n\\$\\$;\\n`)),
    ...["usage_event_lock", "usage_event_attribute", "usage_label_lock", "usage_label_attribute"].map((name) =>
      new RegExp(`CREATE OR REPLACE TRIGGER ${name}\\n[\\s\\S]*?;\\n`)),
  ];
  for (const definition of definitions) {
    const fresh = schema.match(definition)?.[0];
    assert.ok(fresh, `01-schema.sql lacks ${definition.source}`);
    assert.equal(sql.match(definition)?.[0], fresh, definition.source);
  }
});

test("the table, index, functions and triggers of the sums are the same text in the schema and in migration 008", () => {
  const sql = readFileSync(join(PG, "migrations", "008-store-scenario-sums.sql"), "utf8");
  const functions = [
    "usage_scenario_hour_part", "usage_scenario_hour_add", "usage_scenario_hour_of_scenarios",
    "usage_scenario_hour_of_events", "usage_event_delete_scenarios", "usage_scenario_hour_truncate",
    "usage_scenario_hour_guard",
  ];
  const triggers = [
    "usage_scenario_lock", "usage_event_delete_lock", "usage_event_delete_scenarios", "usage_scenario_hour_insert",
    "usage_scenario_hour_update", "usage_scenario_hour_delete", "usage_scenario_hour_event",
    "usage_scenario_hour_truncate", "usage_event_guard_before", "usage_event_guard_after",
    "usage_scenario_guard_before", "usage_scenario_guard_after",
  ];
  const definitions = [
    /CREATE TABLE IF NOT EXISTS usage_scenario_hour \([\s\S]*?\n\);\n/,
    /CREATE UNIQUE INDEX IF NOT EXISTS usage_scenario_hour_key[\s\S]*?;\n/,
    ...functions.map((name) => new RegExp(`CREATE OR REPLACE FUNCTION ${name}\\([\\s\\S]*?\\n\\$\\$;\\n`)),
    ...triggers.map((name) => new RegExp(`CREATE OR REPLACE TRIGGER ${name}\\n[\\s\\S]*?;\\n`)),
  ];
  for (const definition of definitions) {
    const fresh = schema.match(definition)?.[0];
    assert.ok(fresh, `01-schema.sql lacks ${definition.source}`);
    assert.equal(sql.match(definition)?.[0], fresh, definition.source);
  }
});

test("migration 006 adds the home of an event", () => {
  assert.match(migration006(), /ALTER TABLE usage_event ADD COLUMN IF NOT EXISTS home\s+text/);
});
