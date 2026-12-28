// reread.test.js: an event (unit 0006) and a read (unit 0032) read again keep their stored project, end to end through
// the CLI.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import {
  scratch, readOutbox, openCodeDb, ocData1, oc1ReadPart, ccReadCall, ccReadResult,
} from "./helpers.js";
import { sourceHash } from "../src/archive.js";
import { READ_KIND } from "../src/record.js";
import { planArchiveRewrite, writeArchiveRewrite } from "../scripts/lib/rewrite-archive.mjs";
import { rewriteEvents, retagSessions } from "../scripts/lib/rewrite-events.mjs";

const rec = (requestId, { output = 1000 } = {}) => ({
  type: "assistant",
  requestId,
  uuid: requestId,
  sessionId: "sess1",
  timestamp: "2026-09-01T10:00:00Z",
  cwd: "/p",
  gitBranch: "main",
  message: {
    model: "claude-sonnet-5",
    usage: { input_tokens: 100, output_tokens: output, cache_read_input_tokens: 1000 },
  },
});

const byMessage = (dataDir) => Object.fromEntries(readOutbox(dataDir).map((ev) => [ev.message_id, ev]));

/** The lines of every archive file of `dir` ("events" or "reads") under the data directory. */
function archiveLines(dataDir, dir) {
  const root = join(dataDir, dir);
  return readdirSync(root).flatMap((name) =>
    readFileSync(join(root, name), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)),
  );
}

test("backfill keeps the stored project of a Claude Code event it reads again", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  sandbox.writeTranscript([rec("r1"), rec("r2")]);
  assert.equal(sandbox.run("sync", "--no-ship").code, 0);

  rewriteEvents({ dataDir: sandbox.dataDir, map: retagSessions(["sess1"], "/elsewhere"), apply: true });
  const archivedBefore = archiveLines(sandbox.dataDir, "events").length;
  const pricedBefore = byMessage(sandbox.dataDir).r1.priced_at;

  sandbox.writeTranscript([rec("r1", { output: 2000 }), rec("r2"), rec("r3")]);
  const res = sandbox.run("backfill", "--no-ship");
  assert.equal(res.code, 0, res.stderr);

  const events = byMessage(sandbox.dataDir);
  assert.equal(events.r1.project, "/elsewhere");
  assert.equal(events.r2.project, "/elsewhere");
  assert.equal(events.r3.project, "/p");
  assert.equal(events.r1.output_tokens, 2000);
  assert.notEqual(events.r1.priced_at, pricedBefore);
  // r1 changed its tokens and r3 is new: a line for each, none for r2
  const appended = archiveLines(sandbox.dataDir, "events").slice(archivedBefore);
  assert.deepEqual(appended.map((line) => line.message_id).sort(), ["r1", "r3"]);
});

test("sync and backfill keep the stored project of an OpenCode event", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  const db = join(sandbox.dir, "opencode.db");
  openCodeDb(db, {
    sessions: [{ id: "ses1", directory: "/oc" }],
    messages: [
      { id: "m1", session_id: "ses1", time_created: 100, time_updated: 100, data: ocData1() },
      { id: "m2", session_id: "ses1", time_created: 200, time_updated: 200, data: ocData1() },
    ],
  });
  sandbox.writeConfig({ sources: { opencode: { enabled: true, db, billing: "free" } } });
  assert.equal(sandbox.run("sync", "--no-ship").code, 0);
  assert.equal(byMessage(sandbox.dataDir).m1.project, "/oc");

  rewriteEvents({ dataDir: sandbox.dataDir, map: retagSessions(["ses1"], "/elsewhere"), apply: true });

  // The boundary row at the watermark is read again by an ordinary sync.
  const syncRes = sandbox.run("sync", "--no-ship");
  assert.equal(syncRes.code, 0, syncRes.stderr);
  assert.equal(byMessage(sandbox.dataDir).m2.project, "/elsewhere");

  const backfillRes = sandbox.run("backfill", "--no-ship");
  assert.equal(backfillRes.code, 0, backfillRes.stderr);
  const events = byMessage(sandbox.dataDir);
  assert.equal(events.m1.project, "/elsewhere");
  assert.equal(events.m2.project, "/elsewhere");
});

/** Every row of every table of the store, and the text of every archive file. */
function snapshot(dataDir) {
  const db = new DatabaseSync(join(dataDir, "state.sqlite"), { readOnly: true });
  const tables = {};
  try {
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
    for (const { name } of names) tables[name] = db.prepare(`SELECT * FROM "${name}"`).all();
  } finally {
    db.close();
  }
  const files = {};
  for (const dir of ["events", "reads"]) {
    const root = join(dataDir, dir);
    if (!existsSync(root)) continue;
    for (const name of readdirSync(root)) files[`${dir}/${name}`] = readFileSync(join(root, name), "utf8");
  }
  return { tables, files };
}

test("backfill --dry-run reports what a backfill would change and writes nothing", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  sandbox.writeTranscript([rec("r1"), rec("r2")]);
  assert.equal(sandbox.run("sync", "--no-ship").code, 0);
  const moveR2 = (ev) => (ev.message_id === "r2" ? { ...ev, project: "/elsewhere" } : null);
  rewriteEvents({ dataDir: sandbox.dataDir, map: moveR2, apply: true });

  sandbox.writeTranscript([rec("r1", { output: 2000 }), rec("r2"), rec("r3")]);
  const before = snapshot(sandbox.dataDir);
  const dry = sandbox.run("backfill", "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  assert.deepEqual(snapshot(sandbox.dataDir), before);

  const lines = dry.stdout.split("\n");
  assert.ok(lines.includes("new claude-code sess1 r3"), dry.stdout);
  assert.ok(lines.includes("changed claude-code sess1 r1"), dry.stdout);
  assert.ok(lines.some((line) => /^ {2}output_tokens: 1000 -> 2000$/.test(line)), dry.stdout);
  assert.ok(!dry.stdout.includes("sess1 r2"), dry.stdout);
  assert.ok(!lines.some((line) => /^ {2}project:/.test(line)), dry.stdout);
  assert.match(dry.stdout, /would record new=1 changed=1 unchanged=1/);
  assert.ok(lines.some((line) => /^ {2}fields: .*output_tokens=1/.test(line)), dry.stdout);
  assert.equal(lines.at(-2), "  nothing written", dry.stdout);

  const real = sandbox.run("backfill", "--no-ship");
  assert.equal(real.code, 0, real.stderr);
  assert.match(real.stdout, /recorded new=1 changed=1 unchanged=1/);
});

test("backfill --dry-run leaves an installation without a data directory without one", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  sandbox.writeTranscript([rec("r1")]);
  const dry = sandbox.run("backfill", "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  assert.ok(dry.stdout.includes("new claude-code sess1 r1"), dry.stdout);
  assert.equal(existsSync(sandbox.dataDir), false);
});

test("backfill --dry-run does not migrate a store of an older schema", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  sandbox.writeTranscript([rec("r1")]);
  assert.equal(sandbox.run("sync", "--no-ship").code, 0);
  const db = new DatabaseSync(join(sandbox.dataDir, "state.sqlite"));
  db.exec("DROP TABLE outbox_read; DROP TABLE archived_read;");
  db.close();

  const before = snapshot(sandbox.dataDir);
  const dry = sandbox.run("backfill", "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  assert.deepEqual(snapshot(sandbox.dataDir), before);
  assert.deepEqual(Object.keys(before.tables).filter((name) => name.endsWith("_read")), []);
});

test("backfill --dry-run reports a key read twice by its final payload, and counts each write", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  sandbox.writeTranscript([rec("r1")]);
  assert.equal(sandbox.run("sync", "--no-ship").code, 0);
  // Read before sess1.jsonl: the pass writes 2000 tokens, then 1000 again.
  const older = join(sandbox.ccRoot, "proj", "a-copy.jsonl");
  writeFileSync(older, JSON.stringify(rec("r1", { output: 2000 })) + "\n");

  const dry = sandbox.run("backfill", "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  // The tokens go out and come back: only the valuation date differs at the end.
  assert.ok(!dry.stdout.includes("output_tokens"), dry.stdout);
  assert.equal(dry.stdout.match(/^changed claude-code sess1 r1$/gm).length, 1, dry.stdout);
  assert.match(dry.stdout, /would record new=0 changed=2 unchanged=0/);
  assert.match(dry.stdout, /^ {2}fields: priced_at=1$/m);
});

// Files every stored read under `to`, in the store, the archive and its hash, as a move does.
function refileReads(dataDir, to) {
  const map = (read) => ({ ...read, project: to });
  writeArchiveRewrite(planArchiveRewrite({ dir: join(dataDir, "reads"), kind: READ_KIND, map }));
  const db = new DatabaseSync(join(dataDir, "state.sqlite"));
  for (const { pk, payload } of db.prepare("SELECT pk, payload FROM outbox_read").all()) {
    const read = map(JSON.parse(payload));
    db.prepare("UPDATE outbox_read SET payload = ? WHERE pk = ?").run(JSON.stringify(read), pk);
    db.prepare("UPDATE archived_read SET hash = ? WHERE pk = ?").run(sourceHash(READ_KIND, read), pk);
  }
  db.close();
}

const readProjects = (dataDir) => {
  const db = new DatabaseSync(join(dataDir, "state.sqlite"), { readOnly: true });
  try {
    const rows = db.prepare("SELECT payload FROM outbox_read").all().map((row) => JSON.parse(row.payload));
    return Object.fromEntries(rows.map((read) => [read.call_id, read.project]));
  } finally {
    db.close();
  }
};

test("backfill keeps the stored project of a Claude Code read it reads again", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  sandbox.writeTranscript([ccReadCall("t1"), ccReadResult("t1")]);
  assert.equal(sandbox.run("sync", "--no-ship").code, 0);
  refileReads(sandbox.dataDir, "/elsewhere");
  const archived = archiveLines(sandbox.dataDir, "reads").length;

  sandbox.writeTranscript([ccReadCall("t1"), ccReadResult("t1"), ccReadCall("t2"), ccReadResult("t2")]);
  const result = sandbox.run("backfill", "--no-ship");
  assert.equal(result.code, 0, result.stderr);

  assert.deepEqual(readProjects(sandbox.dataDir), { t1: "/elsewhere", t2: "/p" });
  const appended = archiveLines(sandbox.dataDir, "reads").slice(archived);
  assert.deepEqual(appended.map((line) => line.call_id), ["t2"]);
});

test("a sync that reads an OpenCode read again at the watermark keeps its stored project", (context) => {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  const db = join(sandbox.dir, "opencode.db");
  openCodeDb(db, {
    sessions: [{ id: "ses1", directory: "/oc" }],
    messages: [{ id: "m1", session_id: "ses1", time_created: 100, time_updated: 100, data: ocData1() }],
    parts: [{ id: "p1", message_id: "m1", session_id: "ses1", time_updated: 100, data: oc1ReadPart("call1") }],
  });
  sandbox.writeConfig({ sources: { opencode: { enabled: true, db, billing: "free" } } });
  assert.equal(sandbox.run("sync", "--no-ship").code, 0);
  assert.deepEqual(readProjects(sandbox.dataDir), { call1: "/oc" });
  refileReads(sandbox.dataDir, "/elsewhere");
  const archived = archiveLines(sandbox.dataDir, "reads").length;

  const result = sandbox.run("sync", "--no-ship");
  assert.equal(result.code, 0, result.stderr);

  assert.match(result.stdout, /reads recorded new=0 changed=0 unchanged=1/);
  assert.deepEqual(readProjects(sandbox.dataDir), { call1: "/elsewhere" });
  assert.equal(archiveLines(sandbox.dataDir, "reads").length, archived);
});
