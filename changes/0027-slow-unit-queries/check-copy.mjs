// check-copy.mjs: requirements 1 to 3 of unit 0027 on a copy of the server's database. It runs `harness-usage units`
// and every query of the dashboard `harness-units` with the code and the dashboard of one checkout, writes each result
// to a file and prints each time. It only reads.
//
//   node check-copy.mjs <DSN of the copy> <root of a checkout> <output directory>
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
//   node changes/0027-slow-unit-queries/check-copy.mjs $DSN /tmp/before /tmp/result-before
//   docker exec -i harness-copy psql -U harness -d harness < server/postgres/migrations/007-store-attribution.sql
//   node changes/0027-slow-unit-queries/check-copy.mjs $DSN . /tmp/result-after
//   diff -r /tmp/result-before /tmp/result-after && echo equal
//   docker stop harness-copy && git worktree remove --force /tmp/before

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const SINCE = "2026-12-01";
const DAY = 24 * 60 * 60 * 1000;
const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

function parseArguments(argv) {
  const [dsn, root, output] = argv;
  if (!output) throw new Error("usage: check-copy.mjs <DSN of the copy> <root of a checkout> <output directory>");
  const url = new URL(dsn);
  // `host` in the query of a DSN wins over the host before it.
  if (!LOCAL_HOSTS.includes(url.hostname) || url.searchParams.has("host")) {
    throw new Error("the DSN must name localhost or 127.0.0.1: this runs against a copy, not the live server");
  }
  return { dsn, root: resolve(root), output: resolve(output) };
}

// Runs one thing alone, prints how long it took and writes what it returned.
async function measure(output, name, run) {
  const start = performance.now();
  const result = await run();
  console.log(`${((performance.now() - start) / 1000).toFixed(2).padStart(8)} s  ${name}`);
  writeFileSync(join(output, `${name.replaceAll(" ", "-")}.json`), result);
}

function unitsCommand({ dsn, root }, scratch, since) {
  const config = join(scratch, "config.json");
  writeFileSync(config, JSON.stringify({
    device: "check-copy", postgres: { dsn, statementTimeoutMillis: 10 * 60 * 1000 }, features: { units: true },
  }));
  const result = spawnSync(
    process.execPath, ["--no-warnings", join(root, "agent", "src", "cli.js"), "units", "--since", since],
    {
      env: { ...process.env, HOME: scratch, HARNESS_USAGE_CONFIG: config, HARNESS_USAGE_DATA_DIR: scratch },
      encoding: "utf8", maxBuffer: 512 * 1024 * 1024,
    },
  );
  if (result.status !== 0) throw new Error(`units --since ${since} failed: ${result.stderr}`);
  return result.stdout;
}

const quoted = (value) => `'${String(value).replaceAll("'", "''")}'`;

// A query of the dashboard as Grafana sends it.
const filled = (sql, { from, to, project, role, cost, unit }) => sql
  .replaceAll("$__timeFilter(ts)", `ts BETWEEN ${quoted(from)} AND ${quoted(to)}`)
  .replaceAll("${cost:sqlstring}", quoted(cost))
  .replaceAll("${unit:sqlstring}", quoted(unit))
  .replaceAll("$project", project)
  .replaceAll("$role", role);

async function dashboardQueries({ root, output }, client, newest) {
  const file = join(root, "server", "grafana", "dashboards", "harness-units.json");
  const { templating: { list }, panels } = JSON.parse(readFileSync(file, "utf8"));
  const selectors = Object.fromEntries(list.map((selector) => [selector.name, selector]));
  const rowsOf = async (sql) => (await client.query(sql)).rows;
  const variables = {
    from: new Date(newest - 7 * DAY).toISOString(), to: newest.toISOString(), role: selectors.role.allValue,
    project: (await rowsOf(selectors.project.query)).map((row) => quoted(Object.values(row)[0])).join(","),
  };
  variables.unit = (await rowsOf(filled(selectors.unit.query, variables)))[0]?.__value ?? "";
  const [{ scenario }] = await rowsOf("SELECT min(scenario) AS scenario FROM usage_scenario");

  const run = (sql) => async () => JSON.stringify(await rowsOf(sql), null, 1);
  for (const selector of list) {
    await measure(output, `selector ${selector.name}`, run(filled(selector.query, variables)));
  }
  for (const [price, cost] of [["list price", "list price"], ["scenario", scenario]]) {
    for (const panel of panels) {
      const sql = filled(panel.targets[0].rawSql, { ...variables, cost });
      await measure(output, `panel ${panel.id} ${price}`, run(sql));
    }
  }
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const pg = createRequire(join(options.root, "agent", "package.json"))("pg");
  const client = new pg.Client({ connectionString: options.dsn });
  const scratch = mkdtempSync(join(tmpdir(), "check-copy-"));
  mkdirSync(options.output, { recursive: true });
  await client.connect();
  try {
    const { rows: [{ newest }] } = await client.query("SELECT max(ts) AS newest FROM usage_event");
    const dayBefore = new Date(newest - DAY).toISOString().slice(0, 10);
    for (const [name, since] of [[`units since ${SINCE}`, SINCE], ["units since the day before", dayBefore]]) {
      await measure(options.output, name, () => unitsCommand(options, scratch, since));
    }
    await dashboardQueries(options, client, newest);
  } finally {
    await client.end();
    rmSync(scratch, { recursive: true, force: true });
  }
}

await main();
