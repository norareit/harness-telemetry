// reads-contract.test.js: the document of `harness-usage reads` (feature 0012), the command that is the
// contract with AgentRite, and the "reads recorded" check of doctor.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CHECKS } from "../src/doctor.js";
import { parseSince } from "../src/contract-time.js";
import { buildDocument } from "../src/reads-contract.js";
import { LocalStore } from "../src/local-store.js";
import { readKey } from "../src/record.js";
import { ccReadCall, ccReadResult, oc1ReadPart, ocData1, openCodeDb, scratch } from "./helpers.js";

const TMP = [];
const mkTmp = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "harness-usage-contract-")));
  TMP.push(dir);
  return dir;
};
after(() => {
  for (const dir of TMP) rmSync(dir, { recursive: true, force: true });
});

// --- --since -------------------------------------------------------------------

test("parseSince accepts a date, and a date-time with Z, with an offset and without a zone", () => {
  assert.equal(parseSince("2026-11-01").toISOString(), "2026-11-01T00:00:00.000Z");
  assert.equal(parseSince("2026-11-01T09:15:00Z").toISOString(), "2026-11-01T09:15:00.000Z");
  assert.equal(parseSince("2026-11-01T09:15Z").toISOString(), "2026-11-01T09:15:00.000Z");
  assert.equal(parseSince("2026-11-01T09:15:00.250Z").toISOString(), "2026-11-01T09:15:00.250Z");
  assert.equal(parseSince("2026-11-01T09:15:00+02:00").toISOString(), "2026-11-01T07:15:00.000Z");
  assert.equal(parseSince("2026-11-01T09:15:00-05:30").toISOString(), "2026-11-01T14:45:00.000Z");
  assert.equal(parseSince("2026-11-01T09:15:00").toISOString(), "2026-11-01T09:15:00.000Z");
});

test("parseSince refuses a day that does not exist, an hour out of range, and text", () => {
  for (const bad of ["2026-02-30", "2026-13-01", "2026-11-01T25:00:00Z", "2026-11-01T09:61Z", "yesterday", "",
    "2026-11-01 09:00", "2026-11"]) {
    assert.throws(() => parseSince(bad), /ISO 8601/, bad);
  }
});

// --- the document --------------------------------------------------------------

const runRow = (over = {}) => ({
  harness: "claude-code", session_id: "s1", run: "s1", project: "/p", role: "implementer",
  started: new Date("2026-11-02T09:15:00Z"), first_call_input_tokens: "41200", ...over,
});
const readRow = (over = {}) => ({
  harness: "claude-code", session_id: "s1", run: "s1", call_id: "c1", ts: new Date("2026-11-02T09:16:00Z"),
  path: "a.md", whole: true, tokens: "2210", ...over,
});

test("the document has the keys of the contract, with times as seconds and numbers as numbers", () => {
  const document = buildDocument({ since: new Date("2026-11-01T00:00:00Z"), runs: [runRow()], reads: [readRow()] });
  assert.deepEqual(document, {
    version: 1,
    since: "2026-11-01T00:00:00Z",
    runs: [
      {
        harness: "claude-code", project: "/p", role: "implementer", started: "2026-11-02T09:15:00Z",
        first_call_input_tokens: 41200, reads_recorded: true, reads: [{ path: "a.md", whole: true, tokens: 2210 }],
      },
    ],
  });
});

test("milliseconds appear only when they are not zero", () => {
  const document = buildDocument({
    since: new Date("2026-11-01T00:00:00.500Z"),
    runs: [runRow({ started: new Date("2026-11-02T09:15:00.007Z") })],
    reads: [],
  });
  assert.equal(document.since, "2026-11-01T00:00:00.500Z");
  assert.equal(document.runs[0].started, "2026-11-02T09:15:00.007Z");
});

test("role is null without one, and reads_recorded is false with empty reads for Codex, Junie and Antigravity", () => {
  const harnesses = ["codex", "junie", "antigravity", "opencode"];
  const runs = harnesses.map((harness, i) => runRow({ harness, role: null, session_id: `s${i}`, run: `s${i}` }));
  const reads = harnesses.map((harness, i) => readRow({ harness, session_id: `s${i}`, run: `s${i}` }));
  const document = buildDocument({ since: new Date(0), runs, reads });
  assert.deepEqual(
    document.runs.map((run) => [run.harness, run.role, run.reads_recorded, run.reads.length]),
    [["antigravity", null, false, 0], ["codex", null, false, 0], ["junie", null, false, 0], ["opencode", null, true,
      1]],
  );
});

test("a run without reads has an empty reads, and runs and reads come in the order of the contract", () => {
  const document = buildDocument({
    since: new Date(0),
    runs: [
      runRow({ session_id: "b", run: "b", started: new Date("2026-11-03T00:00:00Z") }),
      runRow({ session_id: "a", run: "a2", started: new Date("2026-11-02T00:00:00Z") }),
      runRow({ session_id: "a", run: "a1", started: new Date("2026-11-02T00:00:00Z") }),
      runRow({ harness: "codex", session_id: "z", run: "z", started: new Date("2026-11-02T00:00:00Z") }),
    ],
    reads: [
      readRow({ session_id: "a", run: "a1", call_id: "c2", ts: new Date("2026-11-02T00:00:02Z"), path: "second" }),
      readRow({ session_id: "a", run: "a1", call_id: "c1", ts: new Date("2026-11-02T00:00:02Z"), path: "first" }),
      readRow({ session_id: "a", run: "a1", call_id: "c3", ts: new Date("2026-11-02T00:00:01Z"), path: "earliest" }),
    ],
  });
  assert.deepEqual(document.runs.map((run) => run.harness + run.started), [
    "claude-code2026-11-02T00:00:00Z", "claude-code2026-11-02T00:00:00Z", "codex2026-11-02T00:00:00Z",
    "claude-code2026-11-03T00:00:00Z",
  ]);
  assert.deepEqual(document.runs[0].reads.map((read) => read.path), ["earliest", "first", "second"]);
  assert.deepEqual(document.runs[1].reads, []);
});

// --- the command ---------------------------------------------------------------

test("reads with a bad time exits with 2 and a reason on standard error, and prints nothing", () => {
  const fixture = scratch();
  try {
    const result = fixture.run("reads", "--since", "2026-02-30");
    assert.equal(result.code, 2);
    assert.match(result.stderr, /2026-02-30/);
    assert.equal(result.stdout, "");
  } finally {
    fixture.cleanup();
  }
});

test("reads without --since exits with 2", () => {
  const fixture = scratch();
  try {
    assert.equal(fixture.run("reads").code, 2);
  } finally {
    fixture.cleanup();
  }
});

test("reads without a DSN, and with one that refuses the connection, exits with 1 and prints nothing", () => {
  const fixture = scratch();
  try {
    const none = fixture.run("reads", "--since", "2026-11-01");
    assert.equal(none.code, 1);
    assert.match(none.stderr, /postgres\.dsn/);
    assert.equal(none.stdout, "");
    fixture.writeConfig({ postgres: { dsn: "postgres://u:p@127.0.0.1:1/db", connectionTimeoutMillis: 500 } });
    const refused = fixture.run("reads", "--since", "2026-11-01");
    assert.equal(refused.code, 1);
    assert.notEqual(refused.stderr, "");
    assert.equal(refused.stdout, "");
  } finally {
    fixture.cleanup();
  }
});

// --- doctor: "reads recorded" ---------------------------------------------------

const checkReads = CHECKS.find((check) => check.name === "reads recorded").run;

function doctorScratch() {
  const dir = mkTmp();
  const ccRoot = join(dir, "cc");
  mkdirSync(join(ccRoot, "proj"), { recursive: true });
  const store = new LocalStore({ dataDir: join(dir, "data") });
  const config = { features: { reads: true } };
  const ctx = { ccEnabled: true, ccRoot, ocEnabled: false, ocDb: join(dir, "none.db"), store, config };
  const transcript = join(ccRoot, "proj", "sess1.jsonl");
  const write = (records) => writeFileSync(transcript, records.map((row) => JSON.stringify(row) + "\n").join(""));
  const syncedAt = (seconds) => store.setKV("sync:last_run_started", seconds);
  store.setKV("sync:last_run", 1);
  return { dir, ctx, store, write, transcript, syncedAt, ocDb: join(dir, "oc.db") };
}
const keyOf = (call_id) => readKey({ harness: "claude-code", session_id: "sess1", call_id });
const recorded = (store, call_id) => store.recordRead({
  harness: "claude-code", device: "d", session_id: "sess1", call_id, run: "sess1", ts: "2026-09-01T10:00:05Z",
  path: "a.md", whole: true, chars: 18,
});

test("reads recorded passes on a synced store, leaving out failed, directory, image, pdf and pending calls",
  async () => {
  const fixture = doctorScratch();
  const failed = ccReadResult("t2", {}, { toolUseResult: "Error" });
  failed.message.content[0].is_error = true;
  fixture.write([
    ccReadCall("t1"), ccReadResult("t1"), ccReadCall("t2"), failed, ccReadCall("t3"),
    ccReadResult("t3", {}, { toolUseResult: { type: "image", file: {} } }), ccReadCall("t4"),
    ccReadResult("t4", {}, { toolUseResult: { type: "pdf", file: {} } }), ccReadCall("t5"),
  ]);
  fixture.syncedAt(Date.parse("2030-01-01T00:00:00Z") / 1000);
  recorded(fixture.store, "t1");
  const result = await checkReads(fixture.ctx);
  assert.equal(result.ok, true, result.detail);
});

test("reads recorded fails naming the first read that is not recorded", async () => {
  const fixture = doctorScratch();
  fixture.write([ccReadCall("t1"), ccReadResult("t1"), ccReadCall("t2"), ccReadResult("t2")]);
  fixture.syncedAt(Date.parse("2030-01-01T00:00:00Z") / 1000);
  recorded(fixture.store, "t1");
  const result = await checkReads(fixture.ctx);
  assert.equal(result.ok, false);
  assert.match(result.detail, /t2/);
  assert.match(result.detail, /sess1\.jsonl/);
  assert.equal(fixture.store.hasRead(keyOf("t2")), false);
});

test("reads recorded fails naming a result of a shape it does not recognise", async () => {
  const fixture = doctorScratch();
  fixture.write([ccReadCall("t1"), ccReadResult("t1", {}, { toolUseResult: { type: "text",
    file: { filePath: "/p/a.md" } } })]);
  fixture.syncedAt(Date.parse("2030-01-01T00:00:00Z") / 1000);
  const result = await checkReads(fixture.ctx);
  assert.equal(result.ok, false);
  assert.match(result.detail, /t1/);
  assert.match(result.detail, /unrecognised/);
});

test("reads recorded ignores a call that completed after the last sync began", async () => {
  const fixture = doctorScratch();
  fixture.write([ccReadCall("t1"), ccReadResult("t1")]);
  fixture.syncedAt(Date.parse("2026-09-01T10:00:00Z") / 1000);
  assert.equal((await checkReads(fixture.ctx)).ok, true);
});

test("reads recorded checks OpenCode's read parts and names an unrecorded one", async () => {
  const fixture = doctorScratch();
  openCodeDb(fixture.ocDb, {
    sessions: [{ id: "ses_a", directory: "/p" }],
    messages: [{ id: "m1", session_id: "ses_a", time_created: 1, time_updated: 1, data: ocData1() }],
    parts: [{ id: "p1", session_id: "ses_a", time_updated: 5, data: oc1ReadPart("c1") }],
  });
  fixture.write([]);
  fixture.ctx.ccEnabled = false;
  fixture.ctx.ocEnabled = true;
  fixture.ctx.ocDb = fixture.ocDb;
  fixture.syncedAt(Date.parse("2030-01-01T00:00:00Z") / 1000);
  const missing = await checkReads(fixture.ctx);
  assert.equal(missing.ok, false);
  assert.match(missing.detail, /c1/);
  fixture.store.recordRead({
    harness: "opencode", device: "d", session_id: "ses_a", call_id: "c1", run: "ses_a", ts: 1795000001000, path: "a.md",
    whole: true, chars: 5,
  });
  assert.equal((await checkReads(fixture.ctx)).ok, true);
});

test("reads recorded is absent with features.reads disabled or features absent", async () => {
  const fixture = doctorScratch();
  fixture.write([ccReadCall("t1"), ccReadResult("t1")]);
  fixture.syncedAt(Date.parse("2030-01-01T00:00:00Z") / 1000);
  assert.equal(await checkReads({ ...fixture.ctx, config: { features: { reads: false } } }), null);
  assert.equal(await checkReads({ ...fixture.ctx, config: {} }), null);
});

test("reads recorded passes with a note while the sync that ran with the flag disabled is the last", async () => {
  const fixture = doctorScratch();
  fixture.write([ccReadCall("t1"), ccReadResult("t1")]);
  fixture.syncedAt(Date.parse("2030-01-01T00:00:00Z") / 1000);
  fixture.store.setKV("features:reads:missed", 1);
  const result = await checkReads(fixture.ctx);
  assert.equal(result.ok, true);
  assert.match(result.detail, /features\.reads disabled/);
  assert.match(result.detail, /next sync/);
  assert.doesNotMatch(result.detail, /t1/);
});

test("reads recorded passes with a note before the first sync, and is absent with both sources disabled", async () => {
  const fixture = doctorScratch();
  fixture.store.db.prepare("DELETE FROM kv WHERE key = 'sync:last_run'").run();
  const before = await checkReads(fixture.ctx);
  assert.equal(before.ok, true);
  assert.match(before.detail, /no sync yet/);
  assert.equal(await checkReads({ ...fixture.ctx, ccEnabled: false, ocEnabled: false }), null);
});

test("sync stores when its extraction began", () => {
  const fixture = scratch();
  try {
    fixture.writeTranscript([ccReadCall("t1"), ccReadResult("t1")]);
    assert.equal(fixture.run("sync", "--no-ship").code, 0);
    const db = new DatabaseSync(join(fixture.dataDir, "state.sqlite"), { readOnly: true });
    const kv = Object.fromEntries(db.prepare("SELECT key, value FROM kv").all().map((row) => [row.key,
      Number(row.value)]));
    db.close();
    assert.ok(kv["sync:last_run_started"] > 0);
    assert.ok(kv["sync:last_run_started"] <= kv["sync:last_run"]);
  } finally {
    fixture.cleanup();
  }
});
