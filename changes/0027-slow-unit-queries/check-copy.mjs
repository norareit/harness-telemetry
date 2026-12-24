// check-copy.mjs: requirements 1 to 3 of unit 0027 on a copy of the server's database. It runs `harness-usage units`
// and every query of the dashboard `harness-units` with the code and the dashboard of one checkout, writes each result
// to a file and prints each time. It only reads.
//
//   node check-copy.mjs <DSN of the copy> <root of a checkout> <output directory> <date of the copy, as 2026-12-24>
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
//   DATE=2026-12-24   # the date of the dump
//   node changes/0027-slow-unit-queries/check-copy.mjs $DSN /tmp/before /tmp/result-before $DATE
//   docker exec -i harness-copy psql -v ON_ERROR_STOP=1 -U harness -d harness \
//     < server/postgres/migrations/007-store-attribution.sql   # go on only when it succeeds
//   node changes/0027-slow-unit-queries/check-copy.mjs $DSN . /tmp/result-after $DATE
//   diff -r /tmp/result-before /tmp/result-after && echo equal
//   docker stop harness-copy && git worktree remove --force /tmp/before

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filled, parseArguments, quoted, unitsCommandLine } from "./check-copy-query.mjs";

const SINCE = "2026-12-01";
const DAY = 24 * 60 * 60 * 1000;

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
  const result = spawnSync(...unitsCommandLine(root, since), {
    env: { ...process.env, HOME: scratch, HARNESS_USAGE_CONFIG: config, HARNESS_USAGE_DATA_DIR: scratch },
    encoding: "utf8", maxBuffer: 512 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error(`units --since ${since} failed: ${result.stderr}`);
  return result.stdout;
}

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

// Runs `use` with a client of the copy and a directory of its own, and removes both, also where connecting fails.
async function withCopy({ root, dsn }, use) {
  const pg = createRequire(join(root, "agent", "package.json"))("pg");
  const client = new pg.Client({ connectionString: dsn });
  const scratch = mkdtempSync(join(tmpdir(), "check-copy-"));
  try {
    await client.connect();
    await use(client, scratch);
  } finally {
    await client.end();
    rmSync(scratch, { recursive: true, force: true });
  }
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  mkdirSync(options.output, { recursive: true });
  await withCopy(options, async (client, scratch) => {
    const { rows: [{ newest }] } = await client.query("SELECT max(ts) AS newest FROM usage_event");
    const runs = [[`units since ${SINCE}`, SINCE], ["units since the day before", options.dayBeforeCopy]];
    for (const [name, since] of runs) {
      await measure(options.output, name, () => unitsCommand(options, scratch, since));
    }
    await dashboardQueries(options, client, newest);
  });
}

await main();
