// features-sync.test.js: a sync with the flag `reads` disabled and enabled again (unit 0015), in-process with
// shipping faked. The configuration and the data directory are set before the agent is imported, since the agent
// reads both at import.

import { test, mock, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { FIXTURE_MODELS, ccReadCall, ccReadResult, oc1ReadPart, ocData1, openCodeDb } from "./helpers.js";

const root = mkdtempSync(join(tmpdir(), "harness-usage-features-"));
const dataDir = join(root, "data");
const configPath = join(root, "config.json");
process.env.HARNESS_USAGE_CONFIG = configPath;
process.env.HARNESS_USAGE_DATA_DIR = dataDir;
after(() => rmSync(root, { recursive: true, force: true }));

const { runSync, READS_MISSED_KEY } = await import("../src/sync.js");
const { PostgresSink } = await import("../src/sink-postgres.js");

const transcriptDir = join(root, "cc", "proj");
const homeProjects = join(root, "home", ".claude", "projects", "proj");
const ocPath = join(root, "oc.db");
mkdirSync(transcriptDir, { recursive: true });
mkdirSync(homeProjects, { recursive: true });

const turn = (id, requestId) => ({ ...ccReadCall(id, { file_path: `/p/${id}.md` }), requestId });
const lines = (records) => records.map((record) => JSON.stringify(record) + "\n").join("");
const writeTranscript = (records) => writeFileSync(join(transcriptDir, "sess1.jsonl"), lines(records));
const subagents = join(transcriptDir, "sess1", "subagents");
mkdirSync(subagents, { recursive: true });
const writeSubagent = (records) => {
  writeFileSync(join(subagents, "agent-a1.jsonl"), lines(records));
  writeFileSync(join(subagents, "agent-a1.meta.json"), JSON.stringify({ agentType: "reviewer" }));
};
const writeHome = (records) => writeFileSync(join(homeProjects, "sess2.jsonl"), lines(records));

function writeConfig({ features, postgres = { dsn: null } } = {}) {
  const config = {
    device: "testdev",
    postgres,
    sources: {
      "claude-code": { enabled: true, root: join(root, "cc"), billing: "free" },
      opencode: { enabled: true, db: ocPath, billing: "free" },
      junie: { enabled: false },
      codex: { enabled: false },
      antigravity: { enabled: false },
    },
    homes: [{ home: join(root, "home"), project: "container" }],
    pricing: { modelsJson: FIXTURE_MODELS, catalogDb: null, overrides: null },
    scenarios: [],
  };
  if (features !== undefined) config.features = features;
  writeFileSync(configPath, JSON.stringify(config));
}

const rows = (sql) => {
  const db = new DatabaseSync(join(dataDir, "state.sqlite"), { readOnly: true });
  try {
    return db.prepare(sql).all();
  } finally {
    db.close();
  }
};
const payloads = (table) =>
  rows(`SELECT pk, payload FROM ${table} ORDER BY pk`).map((row) => ({ pk: row.pk, ...JSON.parse(row.payload) }));
const events = () => payloads("outbox");
const reads = () => payloads("outbox_read");
const archivedReads = () => {
  const dir = join(dataDir, "reads");
  try {
    return readdirSync(dir).flatMap((name) => readFileSync(join(dir, name), "utf8").split("\n").filter(Boolean));
  } catch {
    return [];
  }
};
// The time a run priced an event at differs between two fresh stores and is no difference in the event.
const withoutPricedAt = (list) => list.map(({ priced_at, ...rest }) => rest);
const wipe = () => rmSync(dataDir, { recursive: true, force: true });

function writeInputs() {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(ocPath + suffix, { force: true });
  writeTranscript([
    turn("t1", "req-1"), ccReadResult("t1", { filePath: "/p/t1.md" }),
    turn("t2", "req-2"), ccReadResult("t2", { filePath: "/p/t2.md" }),
  ]);
  writeSubagent([{ ...turn("s1", "req-s1"), isSidechain: true }]);
  writeHome([ccReadCall("h1", { file_path: "/p/h1.md" }, { sessionId: "sess2" }),
    ccReadResult("h1", { filePath: "/p/h1.md" }, { sessionId: "sess2" })]);
  openCodeDb(ocPath, {
    sessions: [{ id: "ses_a", directory: "/p" }],
    messages: [{ id: "m1", session_id: "ses_a", time_created: 1, time_updated: 1, data: ocData1() }],
    parts: [{ id: "p1", session_id: "ses_a", time_updated: 5, data: oc1ReadPart("c1") }],
  });
}

test("a sync with reads disabled records the usage events with run and role, and no read", async () => {
  wipe();
  writeInputs();
  writeConfig({ features: { reads: false } });
  const report = await runSync({ noShip: true });
  assert.equal(report.readsDisabled, true);
  assert.equal(report.reads.new, 0);
  assert.equal(reads().length, 0);
  assert.equal(archivedReads().length, 0);
  assert.ok(events().length >= 3);
  const disabled = events();

  wipe();
  writeConfig({ features: { reads: true } });
  const enabled = await runSync({ noShip: true });
  assert.equal(enabled.readsDisabled, undefined);
  assert.equal(reads().length, 4);
  assert.deepEqual(withoutPricedAt(events()), withoutPricedAt(disabled));
  assert.ok(disabled.some((event) => event.run === "a1" && event.role === "reviewer"));
});

test("a sync with a name under features that is not a flag runs as one without it", async () => {
  wipe();
  writeInputs();
  writeConfig({ features: { reads: true } });
  const plain = await runSync({ noShip: true });
  const plainEvents = withoutPricedAt(events());
  const plainReads = reads();
  wipe();
  writeConfig({ features: { reads: true, readz: true } });
  const extra = await runSync({ noShip: true });
  assert.deepEqual(extra.reads, plain.reads);
  assert.deepEqual(extra.recorded, plain.recorded);
  assert.deepEqual(withoutPricedAt(events()), plainEvents);
  assert.deepEqual(reads(), plainReads);
});

test("enabling reads again records every read on disk once, prices nothing again, and the next sync records none",
  async () => {
  wipe();
  writeInputs();
  writeConfig({ features: { reads: true } });
  await runSync({ noShip: true });
  assert.equal(reads().length, 4);

  // While disabled: a further read and a further usage event, in each kind of source.
  writeConfig({ features: { reads: false } });
  writeTranscript([
    turn("t1", "req-1"), ccReadResult("t1", { filePath: "/p/t1.md" }),
    turn("t2", "req-2"), ccReadResult("t2", { filePath: "/p/t2.md" }),
    turn("t3", "req-3"), ccReadResult("t3", { filePath: "/p/t3.md" }),
  ]);
  const missed = await runSync({ noShip: true });
  assert.equal(missed.readsDisabled, true);
  assert.equal(reads().length, 4);
  const before = events();
  assert.ok(before.length >= 3);
  assert.ok(rows(`SELECT value FROM kv WHERE key = '${READS_MISSED_KEY}'`).length === 1);

  writeConfig({ features: { reads: true } });
  const enabled = await runSync({ noShip: true });
  assert.equal(reads().length, 5);
  assert.equal(new Set(reads().map((read) => read.pk)).size, 5);
  assert.equal(archivedReads().length, 5);
  assert.ok(enabled.frozen > 0);
  const after = events();
  assert.equal(new Set(after.map((event) => event.pk)).size, after.length);
  for (const earlier of before) {
    const now = after.find((event) => event.pk === earlier.pk);
    assert.equal(now.priced_at, earlier.priced_at);
    assert.equal(now.cost_usd, earlier.cost_usd);
  }
  assert.equal(rows(`SELECT value FROM kv WHERE key = '${READS_MISSED_KEY}'`).length, 0);

  const next = await runSync({ noShip: true });
  assert.equal(next.reads.new, 0);
});

test("a read queued before the flag was disabled is shipped by a sync with it disabled", async () => {
  wipe();
  writeInputs();
  writeConfig({ features: { reads: true } });
  await runSync({ noShip: true });
  assert.ok(reads().length > 0);

  const upsert = mock.method(PostgresSink.prototype, "upsert", async () => {});
  const upsertScenarios = mock.method(PostgresSink.prototype, "upsertScenarios", async () => {});
  const upsertReads = mock.method(PostgresSink.prototype, "upsertReads", async () => {});
  mock.method(PostgresSink.prototype, "close", async () => {});
  try {
    writeConfig({ features: { reads: false }, postgres: { dsn: "postgres://u:p@127.0.0.1:1/db" } });
    const report = await runSync();
    assert.equal(report.shipError, null);
    assert.equal(upsertReads.mock.callCount(), 1);
    assert.equal(upsertReads.mock.calls[0].arguments[0].length, 4);
    assert.equal(report.shippedReads, 4);
    assert.equal(rows("SELECT pk FROM outbox_read WHERE synced = 0").length, 0);
    assert.ok(upsert.mock.callCount() >= 1 && upsertScenarios.mock.callCount() >= 0);
  } finally {
    mock.restoreAll();
  }
});
