// check-copy-query.mjs: what `check-copy.mjs` works out without touching anything: its arguments, the selections it
// compares and a query of the dashboard `harness-usage` as it is sent.

import { resolve } from "node:path";
import { quoted } from "../0027-slow-unit-queries/check-copy-query.mjs";

const LOCAL_HOSTS = ["localhost", "127.0.0.1"];
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MINUTE = 60 * 1000;
const MODES = { panels: ["dsn", "root", "output"], scenario: ["dsn", "root"] };
const USAGE = "usage: check-copy.mjs panels <DSN of the copy> <root of a checkout> <output directory>\n" +
  "       check-copy.mjs scenario <DSN of the copy> <root of a checkout>";

export function parseArguments(argv) {
  const [mode, ...values] = argv;
  const names = MODES[mode];
  if (!names || values.length !== names.length) throw new Error(USAGE);
  const given = Object.fromEntries(names.map((name, index) => [name, values[index]]));
  const url = new URL(given.dsn);
  // `host` in the query of a DSN wins over the host before it.
  if (!LOCAL_HOSTS.includes(url.hostname) || url.searchParams.has("host")) {
    throw new Error("the DSN must name localhost or 127.0.0.1: this runs against a copy, not the live server");
  }
  const paths = ["root", "output"].filter((name) => name in given).map((name) => [name, resolve(given[name])]);
  return { mode, ...given, ...Object.fromEntries(paths) };
}

/**
 * The five selections of requirement 3. `all` holds every device, harness and model, `one` one of each with usage, and
 * `clockChange` the ends of a range that holds a change of the clock, or null where there is no usage on such a day.
 */
export function selections({ newest, all, one, clockChange }) {
  const range = (name, from, to, variables = all) =>
    ({ name, from: new Date(from).toISOString(), to: new Date(to).toISOString(), ...variables });
  const hourOfNewest = Math.floor(newest.getTime() / HOUR) * HOUR;
  const list = [
    range("30 days", newest - 30 * DAY, newest),
    range("24 hours", newest - DAY, newest),
    range("one of each", newest - 30 * DAY, newest,
      { devices: [one.device], harnesses: [one.harness], models: [one.model] }),
    range("within hours", hourOfNewest - 3 * DAY + 17 * MINUTE + 500, hourOfNewest - HOUR + 42 * MINUTE),
  ];
  return clockChange ? [...list, range("clock change", clockChange.from, clockChange.to)] : list;
}

// A query of the dashboard as Grafana sends it, over `selection`. One pass, so that what is put in is not read again,
// and by a function, so that a `$` in a value stays as it is.
export function filled(sql, { from, to, devices, harnesses, models }) {
  const list = (values) => values.map(quoted).join(",");
  const epoch = (time) => String(Math.floor(Date.parse(time) / 1000));
  const values = {
    "$__timeFrom()": () => quoted(from),
    "$__timeTo()": () => quoted(to),
    "$__unixEpochFrom()": () => epoch(from),
    "$__unixEpochTo()": () => epoch(to),
    "$device": () => list(devices),
    "$harness": () => list(harnesses),
    "$model": () => list(models),
  };
  const macros = /\$__timeFilter\(([\w.]+)\)|\$__(?:time|unixEpoch)(?:From|To)\(\)|\$(?:device|harness|model)/g;
  return sql.replace(macros,
    (name, column) => column ? `${column} BETWEEN ${quoted(from)} AND ${quoted(to)}` : values[name]());
}

/** A node of a plan of `EXPLAIN (ANALYZE, FORMAT JSON)` and every node below it. */
export const nodesOf = (node) => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

// The rows the scans of a table read, those their filter removed included.
export const rowsRead = (plan, table) => nodesOf(plan).filter((node) => node["Relation Name"] === table)
  .reduce((sum, node) =>
    sum + (node["Actual Rows"] + (node["Rows Removed by Filter"] ?? 0)) * node["Actual Loops"], 0);
