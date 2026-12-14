// sink-units.test.js: what the Postgres sink sends for unit 0022, on a pool that records it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { PostgresSink } from "../src/sink-postgres.js";
import { LABEL_FIELD_ORDER, labelKey } from "../src/record.js";

async function recordingSink(answer = () => []) {
  const sink = new PostgresSink({ postgres: { dsn: "postgres://u:p@127.0.0.1:1/db" } });
  await sink.close();
  const queries = [];
  const query = async (sql, params) => {
    queries.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    return { rows: answer(sql, params) };
  };
  sink.pool = { query, connect: async () => ({ query, release: () => {} }) };
  return { sink, queries };
}

const label = (session_id) => ({
  harness: "codex", device: "d", home: "/h", session_id, ts: "2026-12-02T10:00:00.000Z", project: "/p",
  unit: "0001-a", variant: null, role: "reviewer", logged_project: "/p",
});

test("labels are inserted in batches under their keys, and a stored one is left as it is", async () => {
  const { sink, queries } = await recordingSink();
  assert.equal(await sink.upsertLabels([label("a"), label("b"), label("c")], { batchSize: 2 }), 3);
  const columns = ["label_key", ...LABEL_FIELD_ORDER];
  assert.equal(queries.length, 2);
  assert.ok(queries[0].sql.startsWith(`INSERT INTO usage_label (${columns.join(", ")}) VALUES ($1, `));
  assert.ok(queries[0].sql.endsWith("ON CONFLICT (label_key) DO NOTHING"));
  assert.ok(queries[0].sql.includes(`$${2 * columns.length})`));
  assert.deepEqual(queries[1].params,
    [labelKey(label("c")), ...LABEL_FIELD_ORDER.map((field) => label("c")[field])]);
  assert.equal(await sink.upsertLabels([]), 0);
  assert.equal(queries.length, 2);
});

test("homes are set in batches, per home, and only where a row has none", async () => {
  const { sink, queries } = await recordingSink();
  const row = (message_id, home) => ({ harness: "codex", device: "d", session_id: "s", message_id, home });
  await sink.upsertHomes([row("1", "/a"), row("2", "/b"), row("3", "/a"), row("4", "/a")], { batchSize: 2 });
  assert.deepEqual(queries.map((entry) => entry.params), [
    ["/a", "codex", "s", "1", "d", "codex", "s", "3", "d"], ["/a", "codex", "s", "4", "d"],
    ["/b", "codex", "s", "2", "d"],
  ]);
  for (const { sql } of queries) {
    assert.ok(sql.startsWith("UPDATE usage_event SET home = $1 WHERE home IS NULL AND"), sql);
  }
});

test("the schema check expects the label table with its columns, the two views and the home", async () => {
  const absent = new Set(["usage_label", "usage_attributed_price"]);
  const { sink } = await recordingSink((sql, [first]) => {
    if (sql.includes("information_schema.tables")) {
      return first.filter((name) => !absent.has(name)).map((table_name) => ({ table_name }));
    }
    return [];
  });
  assert.deepEqual(await sink.missingTables(), ["usage_label", "usage_attributed_price"]);
  absent.clear();
  const { missingTables, missingColumns } = await sink.schemaGaps();
  assert.deepEqual(missingTables, []);
  const of = (table) => missingColumns.filter((entry) => entry.table === table).map((entry) => entry.column);
  assert.deepEqual(of("usage_label"), ["label_key", ...LABEL_FIELD_ORDER]);
  assert.ok(of("usage_event").includes("home"));
});

test("a home is set on the row of its own device alone, whichever device ships first", async () => {
  for (const [first, second] of [["a", "b"], ["b", "a"]]) {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE usage_event (harness, device, session_id, message_id, home)");
    db.exec("INSERT INTO usage_event VALUES ('codex', 'b', 's', '1', NULL)");
    const { sink } = await recordingSink();
    sink.pool.query = async (sql, params) => {
      const ordered = [];
      const text = sql.replace(/\$(\d+)/g, (_, number) => {
        ordered.push(params[number - 1]);
        return "?";
      });
      return { rows: db.prepare(text).all(...ordered) };
    };
    for (const device of [first, second]) {
      await sink.upsertHomes([{ harness: "codex", device, session_id: "s", message_id: "1", home: `/${device}` }]);
    }
    assert.equal(db.prepare("SELECT home FROM usage_event").get().home, "/b");
    db.close();
  }
});
