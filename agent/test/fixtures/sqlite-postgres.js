// Loaded with `node --import` before the CLI: `pg`'s Pool becomes one over a SQLite file, which HARNESS_TEST_DATABASE
// names, with the tables the sink writes and the schema's two views. It stands in for Postgres as far as the sink's
// statements are SQL that both accept, so that a sync and `units` run end to end without a server.

import pg from "pg";
import { sinkDatabase } from "../helpers.js";

const held = (value) => {
  if (value instanceof Date) return value.toISOString();
  return typeof value === "boolean" ? Number(value) : (value ?? null);
};

async function query(sql, params = []) {
  const ordered = [];
  const text = sql.replace(/\$(\d+)/g, (_, number) => {
    ordered.push(held(params[number - 1]));
    return "?";
  });
  return { rows: db.prepare(text).all(...ordered) };
}

// Set before anything loads the sink, which takes the Pool as it is when it is loaded.
pg.Pool = class {
  query = query;
  async connect() {
    return { query, release: () => {} };
  }
  async end() {}
};

const db = await sinkDatabase(process.env.HARNESS_TEST_DATABASE);
