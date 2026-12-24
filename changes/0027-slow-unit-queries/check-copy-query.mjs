// check-copy-query.mjs: what `check-copy.mjs` works out without touching anything: its arguments, the command it times
// and the query of the dashboard as it is sent.

import { join, resolve } from "node:path";

const LOCAL_HOSTS = ["localhost", "127.0.0.1"];
const DAY = 24 * 60 * 60 * 1000;
const USAGE = "usage: check-copy.mjs <DSN of the copy> <root of a checkout> <output directory> " +
  "<date of the copy, as 2026-12-24>";

function dayBefore(date) {
  const time = Date.parse(`${date}T00:00:00Z`);
  // A day that the month does not have is parsed as one of the next month.
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== date) {
    throw new Error(`the date of the copy must be a date as 2026-12-24, not ${date}`);
  }
  return new Date(time - DAY).toISOString().slice(0, 10);
}

export function parseArguments(argv) {
  const [dsn, root, output, copyDate] = argv;
  if (!copyDate) throw new Error(USAGE);
  const url = new URL(dsn);
  // `host` in the query of a DSN wins over the host before it.
  if (!LOCAL_HOSTS.includes(url.hostname) || url.searchParams.has("host")) {
    throw new Error("the DSN must name localhost or 127.0.0.1: this runs against a copy, not the live server");
  }
  return { dsn, root: resolve(root), output: resolve(output), dayBeforeCopy: dayBefore(copyDate) };
}

// `units` as a device runs it: by the launcher, which finds its node first.
export const unitsCommandLine = (root, since) =>
  [join(root, "agent", "bin", "harness-usage"), ["units", "--since", since]];

export const quoted = (value) => `'${String(value).replaceAll("'", "''")}'`;

// A query of the dashboard as Grafana sends it. One pass, so that what is put in is not read again, and by a function,
// so that a `$` in a value stays as it is.
export const filled = (sql, { from, to, project, role, cost, unit }) => {
  const values = {
    "$__timeFilter(ts)": () => `ts BETWEEN ${quoted(from)} AND ${quoted(to)}`,
    "${cost:sqlstring}": () => quoted(cost),
    "${unit:sqlstring}": () => quoted(unit),
    "$project": () => project,
    "$role": () => role,
  };
  return sql.replace(/\$__timeFilter\(ts\)|\$\{(?:cost|unit):sqlstring\}|\$project|\$role/g, (name) => values[name]());
};
