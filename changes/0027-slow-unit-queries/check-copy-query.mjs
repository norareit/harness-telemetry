// check-copy-query.mjs: what `check-copy.mjs` works out without touching anything: its arguments and the query of the
// dashboard as it is sent.

import { resolve } from "node:path";

const LOCAL_HOSTS = ["localhost", "127.0.0.1"];

export function parseArguments(argv) {
  const [dsn, root, output] = argv;
  if (!output) throw new Error("usage: check-copy.mjs <DSN of the copy> <root of a checkout> <output directory>");
  const url = new URL(dsn);
  // `host` in the query of a DSN wins over the host before it.
  if (!LOCAL_HOSTS.includes(url.hostname) || url.searchParams.has("host")) {
    throw new Error("the DSN must name localhost or 127.0.0.1: this runs against a copy, not the live server");
  }
  return { dsn, root: resolve(root), output: resolve(output) };
}

export const quoted = (value) => `'${String(value).replaceAll("'", "''")}'`;

// A query of the dashboard as Grafana sends it.
export const filled = (sql, { from, to, project, role, cost, unit }) => sql
  .replaceAll("$__timeFilter(ts)", `ts BETWEEN ${quoted(from)} AND ${quoted(to)}`)
  .replaceAll("${cost:sqlstring}", quoted(cost))
  .replaceAll("${unit:sqlstring}", quoted(unit))
  .replaceAll("$project", project)
  .replaceAll("$role", role);
