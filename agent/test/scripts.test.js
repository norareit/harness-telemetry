// scripts.test.js — the shared repair core rewriteEvents (plans/008) and its maps (plans/014).

import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalStore } from "../src/local-store.js";
import { eventKey } from "../src/record.js";
import { rewriteEvents, retagSessions } from "../scripts/lib/rewrite-events.mjs";
import { event } from "./helpers.js";

function withDir(t) {
  const dir = mkdtempSync(join(tmpdir(), "harness-usage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function archiveLines(dir) {
  const evDir = join(dir, "events");
  if (!existsSync(evDir)) return [];
  return readdirSync(evDir)
    .filter((f) => f.endsWith(".jsonl"))
    .flatMap((f) => readFileSync(join(evDir, f), "utf8").split("\n").filter((l) => l.trim()));
}

// Seed a store with two events, close it (rewriteEvents opens its own handle).
function seed(dir, overrides = [{}, { message_id: "m2" }]) {
  const store = new LocalStore({ dataDir: dir });
  for (const o of overrides) store.record(event({ project: "/repo/sub", ...o }));
  store.close();
}

const reroot = (ev) => (ev.project === "/repo/sub" ? { ...ev, project: "/repo" } : null);

test("dry run reports the change but writes nothing", (t) => {
  const dir = withDir(t);
  seed(dir);
  const before = archiveLines(dir);
  const r = rewriteEvents({ dataDir: dir, map: reroot, apply: false });
  assert.equal(r.examined, 2);
  assert.equal(r.changed, 2);
  assert.equal(r.archiveLines, 2);
  assert.deepEqual(archiveLines(dir), before, "archive untouched on a dry run");

  const store = new LocalStore({ dataDir: dir });
  t.after(() => store.close());
  for (const e of store.allEvents()) assert.equal(e.project, "/repo/sub", "outbox untouched");
});

test("an archive that cannot be listed counts as empty for a retag or a reroot", (context) => {
  const dir = withDir(context);
  seed(dir);
  const events = join(dir, "events");
  chmodSync(events, 0o300);

  let result;
  try {
    result = rewriteEvents({ dataDir: dir, map: reroot, apply: false });
  } finally {
    chmodSync(events, 0o700);
  }

  assert.equal(result.changed, 2);
  assert.equal(result.archiveLines, 0);
});

test("apply rewrites outbox, archive and hash together; a re-record is 'unchanged'", (t) => {
  const dir = withDir(t);
  seed(dir);
  const linesBefore = archiveLines(dir).length;

  const r = rewriteEvents({ dataDir: dir, map: reroot, apply: true });
  assert.equal(r.changed, 2);

  const store = new LocalStore({ dataDir: dir });
  t.after(() => store.close());
  for (const e of store.allEvents()) {
    assert.equal(e.project, "/repo", "outbox payload rerooted");
    assert.equal(store.db.prepare("SELECT synced FROM outbox WHERE pk=?").get(eventKey(e)).synced, 0, "re-queued");
  }
  // The archive line count is unchanged (rewritten in place, not appended)...
  assert.equal(archiveLines(dir).length, linesBefore);
  for (const line of archiveLines(dir)) assert.equal(JSON.parse(line).project, "/repo");

  // ...and record() of the rerooted event agrees: identical payload AND hash,
  // so nothing is appended.
  const st = store.record(event({ project: "/repo" }));
  assert.equal(st, "unchanged");
  assert.equal(archiveLines(dir).length, linesBefore);
});

test("a null map leaves an event alone (changed count excludes it)", (t) => {
  const dir = withDir(t);
  seed(dir, [{ project: "/repo/sub" }, { message_id: "m2", project: "/already/root" }]);
  // Only the /repo/sub row maps to something new.
  const r = rewriteEvents({ dataDir: dir, map: reroot, apply: false });
  assert.equal(r.examined, 2);
  assert.equal(r.changed, 1);
});

test("refuses to write while a legacy (pre-v2) archive hash exists", (t) => {
  const dir = withDir(t);
  seed(dir);
  // Corrupt one archived hash to the legacy (non-v2) shape.
  const store = new LocalStore({ dataDir: dir });
  const pk = store.db.prepare("SELECT pk FROM archived LIMIT 1").get().pk;
  store.db.prepare("UPDATE archived SET hash = ? WHERE pk = ?").run("legacyhash", pk);
  store.close();

  const before = archiveLines(dir);
  const r = rewriteEvents({ dataDir: dir, map: reroot, apply: true });
  assert.ok(r.legacy >= 1, "legacy count surfaced");
  assert.deepEqual(archiveLines(dir), before, "nothing written when a legacy hash is present");

  const check = new LocalStore({ dataDir: dir });
  t.after(() => check.close());
  for (const e of check.allEvents()) assert.equal(e.project, "/repo/sub", "outbox untouched");
});

test("retagSessions moves every event of the listed sessions only", (t) => {
  const dir = withDir(t);
  seed(dir, [
    { session_id: "abc-1", project: "/norareit" },
    { session_id: "abc-1", message_id: "m2", project: "/norareit" },
    { session_id: "abc-2", project: "/norareit" }, // a neighbour sharing the prefix
    { session_id: "def", project: "/kit" }, // already on the target
  ]);
  const r = rewriteEvents({ dataDir: dir, map: retagSessions(["abc-1", "def", "abc"], "/kit"), apply: true });
  assert.equal(r.changed, 2, "both messages of abc-1; not def (already there), not abc-2 (no prefix match)");

  const store = new LocalStore({ dataDir: dir });
  t.after(() => store.close());
  const bySession = Object.fromEntries(store.allEvents().map((e) => [e.session_id + "/" + e.message_id, e.project]));
  assert.deepEqual(bySession, {
    "abc-1/m1": "/kit",
    "abc-1/m2": "/kit",
    "abc-2/m1": "/norareit",
    "def/m1": "/kit",
  });
  for (const line of archiveLines(dir)) {
    const e = JSON.parse(line);
    assert.equal(e.project, bySession[e.session_id + "/" + e.message_id], "archive agrees with the outbox");
  }
  assert.equal(store.record(event({ session_id: "abc-1", project: "/kit" })), "unchanged");
});
