// A throwaway Postgres 17 for the tests of SQL: one server per test file, from the binaries of `embedded-postgres`, on
// a free port of 127.0.0.1, with its data and socket in a temporary directory. It needs no Docker and no network, and
// does not run as root.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

const HERE = dirname(fileURLToPath(import.meta.url));
export const SERVER_SQL = join(HERE, "..", "..", "server", "postgres");
export const SCHEMA = readFileSync(join(SERVER_SQL, "init", "01-schema.sql"), "utf8");
export const migration = (file) => readFileSync(join(SERVER_SQL, "migrations", file), "utf8");

const USER = "harness";
const PASSWORD = "throwaway";
// The database each new one is copied from, so that the schema is applied once per server.
const TEMPLATE = "schema";

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.on("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

async function startServer(directory) {
  const port = await freePort();
  const server = new EmbeddedPostgres({
    databaseDir: join(directory, "data"), port, user: USER, password: PASSWORD, persistent: true,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-c", "listen_addresses=127.0.0.1", "-c", `unix_socket_directories=${directory}`,
      "-c", "fsync=off"],
    onLog: () => {}, onError: () => {},
  });
  await server.initialise();
  await server.start();
  return { server, port };
}

// A pool's `end` resolves before the server has dropped its connections, and a server that stops then ends them with
// an error that nothing listens for, which fails the test file.
async function connectionsGone(connectionString) {
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    for (let attempt = 0; attempt < 200; attempt += 1) {
      const { rows } = await client.query(
        `SELECT 1 FROM pg_stat_activity WHERE backend_type = 'client backend' AND pid <> pg_backend_pid()`);
      if (rows.length === 0) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  } finally {
    await client.end();
  }
}

// Whether `statement` waits for a lock and does not finish.
export async function waits(db, statement) {
  let done = false;
  statement.then(() => { done = true; }, () => { done = true; });
  for (let attempt = 0; attempt < 300 && !done; attempt += 1) {
    const locked = await db.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
    if (locked.length) return true;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  return false;
}

// What a migrated database has in common with a fresh one.
const FORM = {
  columns: `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name NOT LIKE 'reference%' ORDER BY 1, 2`,
  indexes: "SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1",
  triggers: `SELECT tgname, tgenabled, pg_get_triggerdef(oid) FROM pg_trigger WHERE NOT tgisinternal ORDER BY 1`,
  functions: `SELECT proname, pg_get_functiondef(oid) FROM pg_proc WHERE pronamespace = 'public'::regnamespace
    ORDER BY 1`,
  // The views unit 0027 adds or changes, and `usage_run`, whose `SELECT *` takes the columns there when it is made.
  views: `SELECT viewname, definition FROM pg_views WHERE schemaname = 'public'
    AND viewname IN ('usage_run', 'usage_scenario_name', 'usage_attributed', 'usage_attributed_price') ORDER BY 1`,
};

export async function form(db) {
  const parts = {};
  for (const [name, sql] of Object.entries(FORM)) parts[name] = await db.query(sql);
  return parts;
}

/**
 * The server of one test file, started at its first database. `database()` gives a new one made from the schema of the
 * server stack, with its `dsn`, a `query` of a connection of its own, more connections and sinks. `stop`
 * goes in the file's `after`.
 */
export function throwawayPostgres() {
  let directory;
  let started;
  let databases = 0;
  const clients = [];
  const sinks = [];

  const dsn = (port, name) => `postgres://${USER}:${PASSWORD}@127.0.0.1:${port}/${name}`;

  async function connect(connectionString) {
    const client = new pg.Client({ connectionString });
    await client.connect();
    clients.push(client);
    return client;
  }

  async function create(port, name, template) {
    const admin = new pg.Client({ connectionString: dsn(port, "postgres") });
    await admin.connect();
    try {
      await admin.query(`CREATE DATABASE ${name}${template ? ` TEMPLATE ${template}` : ""}`);
    } finally {
      await admin.end();
    }
  }

  async function start() {
    directory = mkdtempSync(join(tmpdir(), "harness-pg-"));
    const running = await startServer(directory);
    started = running;
    await create(running.port, TEMPLATE);
    const client = new pg.Client({ connectionString: dsn(running.port, TEMPLATE) });
    await client.connect();
    try {
      await client.query(SCHEMA);
    } finally {
      await client.end();
    }
    return running;
  }

  // The agent is loaded here and not above, so that a test sets HOME before it.
  async function sinkOn(connectionString) {
    const { PostgresSink } = await import("../src/sink-postgres.js");
    const sink = new PostgresSink({ postgres: { dsn: connectionString } });
    sinks.push(sink);
    return sink;
  }

  // Stores rows as a device ships them: events, then what refers to them, then labels.
  async function load(sink, { events = [], scenarios = [], labels = [] }) {
    await sink.upsert(events);
    await sink.upsertScenarios(scenarios);
    await sink.upsertLabels(labels);
  }

  let starting;
  async function database() {
    starting ??= start();
    const { port } = await starting;
    const name = `test${databases += 1}`;
    await create(port, name, TEMPLATE);
    const connectionString = dsn(port, name);
    const client = await connect(connectionString);
    return {
      dsn: connectionString,
      query: async (sql, params) => (await client.query(sql, params)).rows,
      connect: () => connect(connectionString),
      sink: () => sinkOn(connectionString),
      load: async (rows) => load(await sinkOn(connectionString), rows),
    };
  }

  async function stop() {
    await Promise.allSettled([
      ...clients.splice(0).map((client) => client.end()), ...sinks.splice(0).map((sink) => sink.close()),
    ]);
    try {
      if (started) await connectionsGone(dsn(started.port, "postgres"));
      await started?.server.stop();
    } finally {
      if (directory) rmSync(directory, { recursive: true, force: true });
    }
  }

  return { database, stop };
}
