// units-e2e.test.js: from the traces and transcripts through `sync` and the shipping to the document of
// `harness-usage units` (unit 0022), by the command line, with a SQLite file in the place of Postgres.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { CLI, ccSession, ccTurn, inProcessArea, traceLine, writeTrace } from "./helpers.js";

const area = inProcessArea();
after(area.cleanup);

const PRELOAD = pathToFileURL(fileURLToPath(new URL("./fixtures/sqlite-postgres.js", import.meta.url))).href;
const run = (...argv) =>
  execFileSync(process.execPath, ["--no-warnings", "--import", PRELOAD, CLI, ...argv], {
    env: { ...process.env, HARNESS_TEST_DATABASE: join(area.root, "postgres.sqlite") },
    encoding: "utf8",
  });

test("a sync ships usage and labels, and units prints each unit with what it used", () => {
  const config = { postgres: { dsn: "postgres://u:p@server/db" }, scenarios: ["anthropic/claude-sonnet-5"] };
  area.writeConfig(config);
  ccSession(area.home, [ccTurn("one"), ccTurn("two", { timestamp: "2026-12-02T10:30:00Z" })]);
  ccSession(area.box, [ccTurn("boxed", { sessionId: "sess2" })], "sess2");
  writeTrace(area.home, [traceLine(), traceLine({ time: "2026-12-02T11:00:00Z", role: "reviewer" })]);
  writeTrace(area.box, [traceLine({ session: "sess2", unit: "0002-box" })]);

  const synced = run("sync");
  assert.match(synced, /labels stored new=3 unchanged=0/);
  assert.match(synced, /3 events \+ 3 scenario rows \+ 0 reads \+ 3 labels \+ 0 homes upserted/);

  const document = JSON.parse(run("units", "--since", "2026-12-01"));
  assert.deepEqual(document.units.map((unit) => [unit.project, unit.unit, unit.tokens]),
    [["container", "0002-box", 110], ["p", "0001-export", 220]]);
  const [, unit] = document.units;
  assert.deepEqual(unit.usage.map((entry) => [entry.role, entry.session, entry.tokens]),
    [["implementer", "sess1", 110], ["reviewer", "sess1", 110]]);
  assert.equal(unit.cost_usd, unit.scenarios["anthropic/claude-sonnet-5"].cost_usd);
  assert.ok(unit.cost_usd > 0);

  area.writeConfig({ ...config, features: { units: false } });
  assert.match(run("sync"), /labels not stored: the feature flag "units" is disabled/);
});
