// check-copy.test.js: the script of unit 0027 that checks its requirements 1 to 3 on a copy of the server's database.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as query from "../../changes/0027-slow-unit-queries/check-copy-query.mjs";
import { throwawayPostgres } from "./postgres.js";
import { referenceSet } from "./reference.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCRIPT = join(ROOT, "changes", "0027-slow-unit-queries", "check-copy.mjs");
const LOCAL = "postgres://u:p@localhost:5432/db";

const postgres = throwawayPostgres();
after(postgres.stop);
const scratch = mkdtempSync(join(tmpdir(), "harness-check-copy-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

test("the arguments give the day before the copy, across a month and a year", () => {
  const given = (date) => query.parseArguments([LOCAL, "/checkout", "/out", date]);
  assert.deepEqual(given("2026-12-24"),
    { dsn: LOCAL, root: resolve("/checkout"), output: resolve("/out"), dayBeforeCopy: "2026-12-23" });
  assert.equal(given("2027-01-01").dayBeforeCopy, "2026-12-31");
});

test("the arguments are refused without the date of the copy, with a bad one and for another host", () => {
  for (const date of [undefined, "yesterday", "2026-02-30", "2026-12-24T10:00:00Z"]) {
    assert.throws(() => query.parseArguments([LOCAL, "/checkout", "/out", date]), /date|usage/, String(date));
  }
  for (const dsn of ["postgres://u:p@server/db", `${LOCAL}?host=server`]) {
    assert.throws(() => query.parseArguments([dsn, "/checkout", "/out", "2026-12-24"]), /localhost/, dsn);
  }
});

test("the command is that of the checkout's launcher", () => {
  assert.deepEqual(query.unitsCommandLine("/checkout", "2026-12-01"),
    [join("/checkout", "agent", "bin", "harness-usage"), ["units", "--since", "2026-12-01"]]);
});

test("a query is filled once, with each value as it is", () => {
  const sql = "$__timeFilter(ts) AND project IN ($project) AND unit_role IN ($role) AND price = ${cost:sqlstring}" +
    " AND md5(unit_key) = ${unit:sqlstring}";
  const project = [query.quoted("price$&demo"), query.quoted("project$role"), query.quoted("a$$b's $`")].join(",");
  assert.equal(
    query.filled(sql, { from: "f", to: "t", project, role: "'$project'", cost: "$' ${unit:sqlstring}", unit: "$1" }),
    "ts BETWEEN 'f' AND 't' AND project IN ('price$&demo','project$role','a$$b''s $`') AND unit_role IN ('$project')" +
      " AND price = '$'' ${unit:sqlstring}' AND md5(unit_key) = '$1'",
  );
});

test("the script writes every result of a copy, the command since the day before the copy included", async () => {
  const db = await postgres.database();
  await db.load(referenceSet);
  const output = join(scratch, "result");
  execFileSync(process.execPath, [SCRIPT, db.dsn.replace("127.0.0.1", "localhost"), ROOT, output, "2026-12-09"],
    { encoding: "utf8" });
  const result = (name) => JSON.parse(readFileSync(join(output, `${name}.json`), "utf8"));
  assert.equal(result("units-since-the-day-before").since, "2026-12-08T00:00:00Z");
  assert.ok(result("units-since-2026-12-01").units.length > 0);
  // 2 runs of the command, 4 selectors and 4 panels at each of 2 prices.
  assert.equal(readdirSync(output).length, 14);
  assert.ok(result("panel-4-list-price").length > 0);
});

test("the script leaves no temporary directory behind where the copy cannot be reached", () => {
  const temporary = mkdtempSync(join(scratch, "tmp-"));
  const run = spawnSync(process.execPath,
    [SCRIPT, "postgres://u:p@127.0.0.1:1/db", ROOT, join(scratch, "unreached"), "2026-12-09"],
    { env: { ...process.env, TMPDIR: temporary }, encoding: "utf8" });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /ECONNREFUSED/);
  assert.deepEqual(readdirSync(temporary), []);
});
