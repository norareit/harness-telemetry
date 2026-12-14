// postgres-password-e2e.test.js: the commands that connect, with the password in its own file (unit 0025,
// requirements 2 and 5 to 8), against a fake server, and a `sync` in process with shipping faked.

import { test, after, mock } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ccSession, ccTurn, fakePostgres, inProcessArea, scratch } from "./helpers.js";

const PASSWORD = "p@ss:w/o?r#d%41&x=1+ 2'\"\\é";
const OLD_PASSWORD = "old-made-up-password";
// The password as written and as a URL carries it, in the userinfo and in a query.
const FORMS = [PASSWORD, encodeURIComponent(PASSWORD), new URLSearchParams({ p: PASSWORD }).toString().slice(2)];

const COMMANDS = [
  ["sync"],
  ["backfill"],
  ["doctor", "--only", "postgres connection"],
  ["reads", "--since", "2026-12-01"],
  ["units", "--since", "2026-12-01"],
];

// A scratch area with one event to ship, a DSN with another password and the password file with the given mode.
async function device(context, mode) {
  const area = scratch();
  const server = await fakePostgres();
  context.after(async () => {
    await server.close();
    area.cleanup();
  });
  const file = join(area.dir, "postgres-password");
  writeFileSync(file, `${PASSWORD}\n`);
  chmodSync(file, mode);
  const dsn = `postgres://harness:${OLD_PASSWORD}@127.0.0.1:${server.port}/harness?sslmode=disable`;
  area.writeConfig({
    postgres: { dsn, passwordFile: file },
    features: { reads: true, units: true },
  });
  area.writeTranscript([ccTurn("req-1")]);
  return { area, server, file };
}

function storedData(dataDir) {
  const files = readdirSync(dataDir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return files.map((entry) => ({
    name: entry.name,
    content: readFileSync(join(entry.parentPath, entry.name)),
  }));
}

test("every command that connects logs in with the password of the file, and none shows or stores it",
  async (context) => {
    const { area, server } = await device(context, 0o600);
    for (const command of COMMANDS) {
      const before = server.passwords.length;
      const { stdout, stderr } = await area.runAsync(...command);
      const logins = server.passwords.slice(before);
      assert.ok(logins.length > 0, `${command[0]} did not log in: ${stdout}${stderr}`);
      assert.deepEqual([...new Set(logins)], [PASSWORD], command[0]);
      for (const form of FORMS) assert.ok(!`${stdout}${stderr}`.includes(form), command[0]);
      assert.ok(!`${stdout}${stderr}`.includes("DeprecationWarning"), stderr);
    }
    const stored = storedData(area.dataDir);
    assert.ok(stored.some((file) => file.name === "state.sqlite"));
    assert.ok(stored.some((file) => file.name.endsWith(".jsonl")));
    for (const { name, content } of stored) {
      for (const form of FORMS) assert.ok(!content.includes(form), name);
    }
  });

test("with a password file others can read no command connects, and each names the file and the chmod command",
  async (context) => {
    const { area, server, file } = await device(context, 0o644);
    const results = {};
    for (const command of COMMANDS) {
      const result = await area.runAsync(...command);
      results[command[0]] = result;
      const output = `${result.stdout}${result.stderr}`;
      assert.ok(output.includes(`postgres.passwordFile ${file}`), `${command[0]}: ${output}`);
      assert.ok(output.includes(`chmod 600 '${file}'`), `${command[0]}: ${output}`);
    }
    assert.equal(server.connections, 0);
    assert.match(results.doctor.stdout, /\[FAIL\] postgres connection/);
    assert.notEqual(results.doctor.code, 0);
    assert.equal(results.sync.code, 3);
    assert.match(results.sync.stdout, /ship: FAILED .*1 events .*queued locally/);
  });

test("doctor shows no password that the DSN and the file share, however the DSN spells it", async (context) => {
  const { area, server, file } = await device(context, 0o600);
  const password = "made-up-shared-password";
  writeFileSync(file, password);
  const at = `127.0.0.1:${server.port}/harness?sslmode=disable`;
  for (const dsn of [
    `postgres://harness@${at}&%70assword=${password}`,
    `postgres://harness:${password}&password=more@${at}`,
  ]) {
    area.writeConfig({ postgres: { dsn, passwordFile: file } });
    const { stdout, stderr } = await area.runAsync("doctor", "--only", "postgres connection");
    assert.match(stdout, /\[FAIL\] postgres connection/);
    assert.ok(!`${stdout}${stderr}`.includes(password), stdout);
  }
  assert.deepEqual(server.passwords, [password, password]);
});

test("a sync with the password file missing keeps the rows queued, and the next one after it is there ships them",
  async (context) => {
    const area = inProcessArea();
    context.after(() => {
      mock.restoreAll();
      area.cleanup();
    });
    const { runSync } = await import("../src/sync.js");
    const { PostgresSink } = await import("../src/sink-postgres.js");
    for (const name of ["upsert", "upsertHomes", "upsertScenarios", "upsertReads", "upsertLabels", "close"]) {
      mock.method(PostgresSink.prototype, name, async () => {});
    }
    const file = join(area.root, "postgres-password");
    area.writeConfig({ postgres: { dsn: "postgres://harness@127.0.0.1:1/harness", passwordFile: file } });
    ccSession(area.home, [ccTurn("req-1")]);

    const failed = await runSync();
    assert.equal(failed.shipError, `postgres.passwordFile ${file}: the file does not exist`);
    assert.equal(failed.unsynced, 1);
    assert.equal(failed.lastShipOkAt, null);
    assert.equal(area.events().length, 1);
    assert.equal(area.archived("events").length, 1);
    assert.equal(area.rows("SELECT count(*) AS count FROM outbox WHERE synced = 0")[0].count, 1);
    assert.equal(area.rows("SELECT count(*) AS count FROM kv WHERE key = 'sync:last_ship_ok'")[0].count, 0);

    writeFileSync(file, "made-up-password\n", { mode: 0o600 });
    const shipped = await runSync();
    assert.equal(shipped.shipError, null);
    assert.equal(shipped.shipped, 1);
    assert.equal(area.rows("SELECT count(*) AS count FROM outbox WHERE synced = 0")[0].count, 0);
  });
