// Loaded with `node --import` before the CLI: `pg`'s Pool becomes one over a SQLite file, which HARNESS_TEST_DATABASE
// names, with the tables the sink writes and the schema's two views. It stands in for Postgres as far as the sink's
// statements are SQL that both accept, so that a sync and `units` run end to end without a server.

import pg from "pg";
import { sinkDatabase, sqliteQuery } from "../helpers.js";

let query;

// Set before anything loads the sink, which takes the Pool as it is when it is loaded.
pg.Pool = class {
  query = (sql, params) => query(sql, params);
  async connect() {
    return { query: this.query, release: () => {} };
  }
  async end() {}
};

query = sqliteQuery(await sinkDatabase(process.env.HARNESS_TEST_DATABASE));
