// reread.test.js — an event read again keeps its stored project (unit 0006), end to end through the CLI.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { scratch, readOutbox, openCodeDb, ocData1 } from "./helpers.js";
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

test("backfill keeps the stored project of a Claude Code event it reads again", (t) => {
  const s = scratch();
  t.after(s.cleanup);
  s.writeTranscript([rec("r1"), rec("r2")]);
  assert.equal(s.run("sync", "--no-ship").code, 0);

  rewriteEvents({ dataDir: s.dataDir, map: retagSessions(["sess1"], "/elsewhere"), apply: true });
  const archivedBefore = archiveLines(s.dataDir, "events").length;

  s.writeTranscript([rec("r1", { output: 2000 }), rec("r2"), rec("r3")]);
  const res = s.run("backfill", "--no-ship");
  assert.equal(res.code, 0, res.stderr);

  const events = byMessage(s.dataDir);
  assert.equal(events.r1.project, "/elsewhere");
  assert.equal(events.r2.project, "/elsewhere");
  assert.equal(events.r3.project, "/p");
  assert.equal(events.r1.output_tokens, 2000);
  assert.notEqual(events.r1.priced_at, null);
  // r1 changed its tokens and r3 is new: two lines more, none for r2
  assert.equal(archiveLines(s.dataDir, "events").length, archivedBefore + 2);
});

test("sync and backfill keep the stored project of an OpenCode event", (t) => {
  const s = scratch();
  t.after(s.cleanup);
  const db = join(s.dir, "opencode.db");
  openCodeDb(db, {
    sessions: [{ id: "ses1", directory: "/oc" }],
    messages: [
      { id: "m1", session_id: "ses1", time_created: 100, time_updated: 100, data: ocData1() },
      { id: "m2", session_id: "ses1", time_created: 200, time_updated: 200, data: ocData1() },
    ],
  });
  s.writeConfig({ sources: { opencode: { enabled: true, db, billing: "free" } } });
  assert.equal(s.run("sync", "--no-ship").code, 0);
  assert.equal(byMessage(s.dataDir).m1.project, "/oc");

  rewriteEvents({ dataDir: s.dataDir, map: retagSessions(["ses1"], "/elsewhere"), apply: true });

  // The boundary row at the watermark is read again by an ordinary sync.
  const syncRes = s.run("sync", "--no-ship");
  assert.equal(syncRes.code, 0, syncRes.stderr);
  assert.equal(byMessage(s.dataDir).m2.project, "/elsewhere");

  const backfillRes = s.run("backfill", "--no-ship");
  assert.equal(backfillRes.code, 0, backfillRes.stderr);
  const events = byMessage(s.dataDir);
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

test("backfill --dry-run reports what a backfill would change and writes nothing", (t) => {
  const s = scratch();
  t.after(s.cleanup);
  s.writeTranscript([rec("r1"), rec("r2")]);
  assert.equal(s.run("sync", "--no-ship").code, 0);
  rewriteEvents({ dataDir: s.dataDir, map: (ev) => (ev.message_id === "r2" ? { ...ev, project: "/elsewhere" } : null), apply: true });

  s.writeTranscript([rec("r1", { output: 2000 }), rec("r2"), rec("r3")]);
  const before = snapshot(s.dataDir);
  const dry = s.run("backfill", "--dry-run");
  assert.equal(dry.code, 0, dry.stderr);
  assert.deepEqual(snapshot(s.dataDir), before);

  const lines = dry.stdout.split("\n");
  assert.ok(lines.includes("new claude-code sess1 r3"), dry.stdout);
  assert.ok(lines.includes("changed claude-code sess1 r1"), dry.stdout);
  assert.ok(lines.some((line) => /^ {2}output_tokens: 1000 -> 2000$/.test(line)), dry.stdout);
  assert.ok(!dry.stdout.includes("sess1 r2"), dry.stdout);
  assert.ok(!lines.some((line) => /^ {2}project:/.test(line)), dry.stdout);
  assert.match(dry.stdout, /would record new=1 changed=1 unchanged=1/);
  assert.ok(lines.some((line) => /^ {2}fields: .*output_tokens=1/.test(line)), dry.stdout);
  assert.equal(lines.at(-2), "  nothing written", dry.stdout);

  const real = s.run("backfill", "--no-ship");
  assert.equal(real.code, 0, real.stderr);
  assert.match(real.stdout, /recorded new=1 changed=1 unchanged=1/);
});
