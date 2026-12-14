// units-sync.test.js: a sync with the flag `units` disabled and enabled, and the shipping of labels (unit 0022,
// requirements 3, 4, 7 and 17), in process with shipping faked.

import { test, after, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, rmSync } from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { ccSession, ccTurn, inProcessArea, traceLine, writeTrace } from "./helpers.js";

const area = inProcessArea();
after(area.cleanup);
beforeEach(() => {
  mock.restoreAll();
  area.wipe();
});

const { runSync } = await import("../src/sync.js");
const { PostgresSink } = await import("../src/sink-postgres.js");
const { LocalStore } = await import("../src/local-store.js");

const flag = (units, over) => area.writeConfig({ features: { reads: true, units }, ...over });
const dsn = { postgres: { dsn: "postgres://u:p@127.0.0.1:1/db" } };
const withoutPricedAt = (events) => events.map(({ priced_at, ...rest }) => rest);
const unsyncedLabels = () => area.rows("SELECT count(*) AS count FROM outbox_label WHERE synced = 0")[0].count;

function fill() {
  ccSession(area.home, [ccTurn("req-1")]);
  writeTrace(area.home, [traceLine()]);
}

function fakeSink(labels = async () => {}) {
  const calls = [];
  const record = (name, then = async () => {}) => mock.method(PostgresSink.prototype, name, async (rows) => {
    calls.push(name);
    await then(rows);
  });
  record("upsert");
  record("upsertScenarios");
  record("upsertReads");
  record("close");
  return { calls, upsertLabels: record("upsertLabels", labels) };
}

test("a sync with units disabled opens no trace, stores no label and says so, and records the same events",
  async () => {
    fill();
    flag(false);
    const opened = mock.method(fsPromises, "stat");
    syncBuiltinESMExports();
    const report = await runSync({ noShip: true });
    assert.equal(report.unitsDisabled, true);
    assert.deepEqual(report.labels, { new: 0, unchanged: 0 });
    assert.equal(area.labels().length, 0);
    assert.equal(area.archived("labels").length, 0);
    assert.ok(!opened.mock.calls.some((call) => String(call.arguments[0]).endsWith("trace.jsonl")));
    mock.restoreAll();
    syncBuiltinESMExports();
    const disabled = withoutPricedAt(area.events());

    area.wipe();
    fill();
    flag(true);
    // The same watch sees the trace once units is enabled, so that the assertion above can fail.
    const watched = mock.method(fsPromises, "stat");
    syncBuiltinESMExports();
    const enabled = await runSync({ noShip: true });
    assert.ok(watched.mock.calls.some((call) => String(call.arguments[0]).endsWith("trace.jsonl")));
    mock.restoreAll();
    syncBuiltinESMExports();
    assert.equal(enabled.unitsDisabled, undefined);
    assert.equal(area.labels().length, 1);
    assert.deepEqual(withoutPricedAt(area.events()), disabled);
  });

test("enabling units, also after syncs with it disabled, stores the labels of the traces on disk", async () => {
  flag(true);
  ccSession(area.home, [ccTurn("req-1")]);
  await runSync({ noShip: true });
  flag(false);
  writeTrace(area.home, [traceLine()]);
  await runSync({ noShip: true });
  assert.equal(area.labels().length, 0);
  flag(true);
  const report = await runSync({ noShip: true });
  assert.deepEqual(report.labels, { new: 1, unchanged: 0 });
  assert.deepEqual(area.events().map((event) => event.home), [area.home]);
});

test("labels queued before units was disabled are shipped, after the events", async () => {
  fill();
  flag(true);
  await runSync({ noShip: true });
  const sink = fakeSink();
  flag(false, dsn);
  const report = await runSync();
  assert.equal(report.shipError, null);
  assert.equal(report.shippedLabels, 1);
  assert.equal(unsyncedLabels(), 0);
  assert.ok(sink.calls.indexOf("upsert") < sink.calls.indexOf("upsertLabels"));
  assert.equal(sink.upsertLabels.mock.calls[0].arguments[0][0].unit, "0001-export");
});

test("labels alone are work to ship, and a failed ship leaves them queued", async () => {
  flag(true, dsn);
  writeTrace(area.home, [traceLine()]);
  fakeSink(async () => {
    throw new Error("refused");
  });
  const failed = await runSync();
  assert.match(failed.shipError, /refused/);
  assert.equal(failed.unsyncedLabels, 1);
  assert.equal(unsyncedLabels(), 1);
  assert.equal(failed.lastShipOkAt, null);

  mock.restoreAll();
  const sink = fakeSink();
  const report = await runSync();
  assert.equal(report.shippedLabels, 1);
  assert.equal(report.unsyncedLabels, 0);
  assert.equal(unsyncedLabels(), 0);
  assert.deepEqual(sink.calls.filter((call) => call !== "close"), ["upsertLabels"]);
  assert.notEqual(report.lastShipOkAt, null);
});

test("restore-archive and compact-archive treat the labels alike with units disabled", async () => {
  fill();
  flag(true);
  await runSync({ noShip: true });
  flag(false);
  for (const suffix of ["", "-wal", "-shm"]) rmSync(join(area.dataDir, `state.sqlite${suffix}`), { force: true });
  const store = new LocalStore();
  try {
    assert.equal(store.importArchive().labels.restored, 1);
    assert.equal(store.compactArchive().labels.linesAfter, 1);
  } finally {
    store.close();
  }
  assert.equal(area.labels().length, 1);
});

test("a trace that cannot be read does not end the sync, nor the reading of the other traces",
  { skip: process.getuid?.() === 0 && "root reads any file" }, async () => {
    fill();
    const own = writeTrace(area.home, [traceLine()]);
    writeTrace(area.box, [traceLine({ unit: "0002-box" })]);
    chmodSync(own, 0o000);
    const report = await runSync({ noShip: true });
    chmodSync(own, 0o600);
    assert.deepEqual(report.labels, { new: 1, unchanged: 0 });
    assert.equal(area.events().length, 1);
  });
