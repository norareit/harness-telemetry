// check-copy.mjs: requirements 1, 2, 3, 8 and 10 of unit 0029 on a copy of the server's database, with the code and
// the dashboard of one checkout.
//
//   node check-copy.mjs panels <DSN of the copy> <root of a checkout> <output directory>
//   node check-copy.mjs scenario <DSN of the copy> <root of a checkout>
//
// `panels` runs every query of panels 40 to 42 of `harness-usage` for the selections of requirement 3, prints the time
// of a second run and the rows of usage_event and usage_scenario it reads, and writes the rows. `scenario` stores one
// new scenario for every stored event, in the batches the agent sends, prints how long that took, compares the sums
// with the join where there are sums, and deletes the scenario again.
//
// The checkout needs `npm ci` in its `agent/`. On the server or a machine no faster, with a new dump at hand, and from
// the root of the unit's checkout:
//
//   docker run -d --rm --name harness-copy -p 127.0.0.1:55432:5432 -e POSTGRES_USER=harness \
//     -e POSTGRES_PASSWORD=copy -e POSTGRES_DB=harness postgres:17-alpine -c shared_buffers=256MB -c work_mem=16MB
//   docker exec -i harness-copy pg_restore -U harness -d harness --no-owner < harness-telemetry-<time>.dump
//   docker exec harness-copy psql -U harness -d harness -c ANALYZE
//   git worktree add /tmp/before master && (cd /tmp/before/agent && npm ci)
//   DSN=postgres://harness:copy@127.0.0.1:55432/harness
//   CHECK=changes/0029-faster-counterfactual-panels/check-copy.mjs
//   MIGRATE() { docker exec -i harness-copy psql -v ON_ERROR_STOP=1 -U harness -d harness \
//     < server/postgres/migrations/008-store-scenario-sums.sql; }
//   node $CHECK panels $DSN /tmp/before /tmp/result-before
//   node $CHECK scenario $DSN /tmp/before
//   MIGRATE   # go on only when it succeeds
//   node $CHECK panels $DSN . /tmp/result-after
//   node $CHECK scenario $DSN .
//   diff -r /tmp/result-before /tmp/result-after && echo equal
//   MIGRATE && node $CHECK panels $DSN . /tmp/result-again && diff -r /tmp/result-before /tmp/result-again
//
// For requirement 10, run `node $CHECK scenario $DSN .` again and, when it says that it stores, run `MIGRATE` in
// another shell. It then compares the sums with the join. At the end:
//
//   docker stop harness-copy && git worktree remove --force /tmp/before

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { filled, parseArguments, selections } from "./check-copy-query.mjs";

const SCENARIO = "check-copy/new";
// What ties an order of a panel's query leaves open, by panel.
const TIE_BREAK = {
  40: ", 2", 41: ", scenario, cache_model, device", 42: ", scenario, cache_model, actual_cost_usd",
};

const seconds = (since) => ((performance.now() - since) / 1000).toFixed(3);

const rowsOf = async (client, sql, params) => (await client.query(sql, params)).rows;

// The last change of the clock in Europe/Brussels with usage on that day, as a range around that day.
async function clockChange(client) {
  const [range] = await rowsOf(client, `
    SELECT (day - 1)::timestamp AT TIME ZONE 'Europe/Brussels' + interval '30 minutes' AS "from",
           (day + 2)::timestamp AT TIME ZONE 'Europe/Brussels' - interval '30 minutes' AS "to"
    FROM (SELECT DISTINCT (ts AT TIME ZONE 'Europe/Brussels')::date AS day FROM usage_event) used
    WHERE (day + 1)::timestamp AT TIME ZONE 'Europe/Brussels' - day::timestamp AT TIME ZONE 'Europe/Brussels'
          <> interval '24 hours'
    ORDER BY day DESC LIMIT 1`);
  if (!range) console.log("the copy holds no usage on a day the clock changes: selection 5 is left out");
  return range ?? null;
}

async function selectionsOf(client) {
  const [{ newest }] = await rowsOf(client, "SELECT max(ts) AS newest FROM usage_event");
  const column = async (expression) => {
    const sql = `SELECT DISTINCT ${expression} AS value FROM usage_event ORDER BY 1`;
    return (await rowsOf(client, sql)).map((row) => row.value);
  };
  const all = {
    devices: await column("device"), harnesses: await column("harness"),
    models: await column("COALESCE(model, '(unknown)')"),
  };
  // By the priced scenario rows of local usage, without which panel 41 would be empty.
  const [one] = await rowsOf(client, `
    SELECT device, harness, COALESCE(model, '(unknown)') AS model
    FROM usage_event JOIN usage_scenario USING (harness, session_id, message_id)
    WHERE billing = 'local' AND usage_scenario.priced_by <> 'none' AND ts >= $1::timestamptz - interval '30 days'
    GROUP BY 1, 2, 3 ORDER BY count(*) DESC, 1, 2, 3 LIMIT 1`, [newest]);
  if (!one) {
    throw new Error("the copy holds no local usage with a priced scenario in its last 30 days, for selection 3");
  }
  return selections({ newest, all, one, clockChange: await clockChange(client) });
}

const nodesOf = (node) => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

async function rowsRead(client, sql) {
  const [{ "QUERY PLAN": [{ Plan }] }] = await rowsOf(client, `EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`);
  const of = (table) => nodesOf(Plan).filter((node) => node["Relation Name"] === table).reduce((sum, node) =>
    sum + (node["Actual Rows"] + (node["Rows Removed by Filter"] ?? 0)) * node["Actual Loops"], 0);
  return { events: of("usage_event"), scenarios: of("usage_scenario") };
}

async function cutHours(client, { from, to }) {
  const [counts] = await rowsOf(client, `
    WITH bounds AS (
      SELECT date_trunc('hour', $1::timestamptz + interval '1 hour' - interval '1 microsecond', 'UTC') AS first_whole,
             date_trunc('hour', $2::timestamptz, 'UTC') AS after_whole
    ), cut AS (
      SELECT harness, session_id, message_id FROM usage_event, bounds
      WHERE ts BETWEEN $1 AND $2 AND (ts < first_whole OR ts >= GREATEST(first_whole, after_whole))
    )
    SELECT (SELECT count(*) FROM cut)::int AS events,
           (SELECT count(*) FROM cut JOIN usage_scenario USING (harness, session_id, message_id))::int AS scenarios`,
  [from, to]);
  return counts;
}

async function measurePanel(client, output, selection, panel, target) {
  const sql = filled(target.rawSql, selection);
  await client.query(sql);
  const start = performance.now();
  await client.query(sql);
  const name = `${selection.name}, panel ${panel.id} ${target.refId}`;
  console.log(`${seconds(start).padStart(8)} s  ${name}`);
  const read = await rowsRead(client, sql);
  const cut = panel.id === 40 ? await cutHours(client, selection) : { events: 0, scenarios: 0 };
  console.log(`            reads ${read.events} events and ${read.scenarios} scenario rows, ` +
    `the cut hours hold ${cut.events} and ${cut.scenarios}`);
  const { fields, rows } = await client.query(`${sql}${TIE_BREAK[panel.id]}`);
  const columns = fields.map((field) => [field.name, field.dataTypeID]);
  writeFileSync(join(output, `${name.replaceAll(/[ ,]+/g, "-")}.json`), JSON.stringify({ columns, rows }, null, 1));
}

async function panels({ root, output }, client) {
  mkdirSync(output, { recursive: true });
  const file = join(root, "server", "grafana", "dashboards", "harness-usage.json");
  const counterfactual = JSON.parse(readFileSync(file, "utf8")).panels.filter((panel) => panel.id in TIE_BREAK);
  const queries = counterfactual.flatMap((panel) => panel.targets.map((target) => ({ panel, target })));
  for (const selection of await selectionsOf(client)) {
    for (const { panel, target } of queries) await measurePanel(client, output, selection, panel, target);
  }
}

// Times each statement of the sink's connections, so that its batches are measured as it makes them.
function timedBatches(sink) {
  const times = [];
  const connect = sink.pool.connect.bind(sink.pool);
  sink.pool.connect = async () => {
    const client = await connect();
    const query = client.query.bind(client);
    client.query = async (...args) => {
      const start = performance.now();
      const result = await query(...args);
      times.push(performance.now() - start);
      return result;
    };
    return client;
  };
  return times;
}

const DIFFERENCES = `
  WITH joined AS (
    SELECT date_trunc('hour', e.ts, 'UTC') AS hour, e.device, e.harness, e.model, e.project, e.billing, s.scenario,
      s.cache_model, count(*) AS responses, sum(e.input_tokens + e.output_tokens + e.reasoning_tokens) AS tokens,
      sum(e.cost_usd) AS actual_cost_usd, sum(s.cost_usd) AS scenario_cost_usd
    FROM usage_event e
    JOIN usage_scenario s ON s.harness = e.harness AND s.session_id = e.session_id AND s.message_id = e.message_id
    WHERE s.priced_by <> 'none'
    GROUP BY 1, 2, 3, 4, 5, 6, 7, 8
  ), summed AS (
    SELECT hour, device, harness, model, project, billing, scenario, cache_model, responses, tokens, actual_cost_usd,
      scenario_cost_usd
    FROM usage_scenario_hour
  )
  SELECT count(*)::int AS differences FROM (
    (TABLE joined EXCEPT ALL TABLE summed) UNION ALL (TABLE summed EXCEPT ALL TABLE joined)
  ) different`;

async function compareSums(client) {
  const [{ sums }] = await rowsOf(client, "SELECT to_regclass('usage_scenario_hour') IS NOT NULL AS sums");
  if (!sums) return;
  const [{ differences }] = await rowsOf(client, DIFFERENCES);
  if (differences) throw new Error(`the sums differ from the join in ${differences} rows`);
  console.log("the sums equal the join");
}

// The scenario mode deletes every row of its scenario, so the name has to be free.
async function assertNameFree(client) {
  const stored = await rowsOf(client, "SELECT 1 FROM usage_scenario WHERE scenario = $1 LIMIT 1", [SCENARIO]);
  if (stored.length) throw new Error(`the scenario ${SCENARIO} is stored already: this run would delete its rows`);
}

async function scenario({ root, dsn }, client) {
  await assertNameFree(client);
  const module = pathToFileURL(join(root, "agent", "src", "sink-postgres.js"));
  const { PostgresSink } = await import(module);
  const events = await rowsOf(client, `SELECT harness, session_id, message_id FROM usage_event
    ORDER BY harness, session_id, message_id`);
  const priced = { scenario: SCENARIO, cost_usd: 0.000001, cache_model: "none", priced_by: "table",
    priced_at: new Date().toISOString() };
  const sink = new PostgresSink({ postgres: { dsn } });
  const times = timedBatches(sink);
  try {
    console.log(`storing a new scenario for ${events.length} events`);
    const start = performance.now();
    await sink.upsertScenarios(events.map((event) => ({ ...event, ...priced })));
    console.log(`${seconds(start).padStart(8)} s  ${times.length} batches, the slowest ` +
      `${(Math.max(...times) / 1000).toFixed(3)} s`);
    await compareSums(client);
  } finally {
    await sink.close();
    await client.query("DELETE FROM usage_scenario WHERE scenario = $1", [SCENARIO]);
  }
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const pg = createRequire(join(options.root, "agent", "package.json"))("pg");
  const client = new pg.Client({ connectionString: options.dsn });
  try {
    await client.connect();
    await { panels, scenario }[options.mode](options, client);
  } finally {
    await client.end();
  }
}

await main();
