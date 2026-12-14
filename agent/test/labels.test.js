// labels.test.js: a label is stored once, kept, archived and restored (unit 0022, requirement 4).

import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inProcessArea, traceLine, writeTrace } from "./helpers.js";

const area = inProcessArea();
after(area.cleanup);
beforeEach(() => area.wipe());

const { runSync } = await import("../src/sync.js");
const { LocalStore } = await import("../src/local-store.js");
const { projectRootOf } = await import("../src/project.js");

const sync = () => runSync({ noShip: true });

test("a line read twice gives one label, in the store and in the archive", async () => {
  writeTrace(area.home, [traceLine(), traceLine()]);
  const first = await sync();
  assert.deepEqual(first.labels, { new: 1, unchanged: 1 });
  const second = await sync();
  assert.deepEqual(second.labels, { new: 0, unchanged: 2 });
  assert.equal(area.labels().length, 1);
  assert.equal(area.archived("labels").length, 1);
  assert.equal(area.rows("SELECT count(*) AS count FROM outbox_label WHERE synced = 0")[0].count, 1);
});

test("a line read after its repository was renamed gives no second label, which keeps its project", async () => {
  const repository = join(area.root, "before");
  mkdirSync(join(repository, ".git"), { recursive: true });
  mkdirSync(join(repository, "sub"));
  writeTrace(area.home, [traceLine({ project: join(repository, "sub") })]);
  await sync();
  renameSync(join(repository, ".git"), join(area.root, "kept-git"));
  projectRootOf.cache.clear();
  await sync();
  assert.deepEqual(area.labels().map((label) => label.project), [repository]);
  rmSync(join(area.root, "kept-git"), { recursive: true });
  rmSync(repository, { recursive: true });
});

test("a line read after the project of its home changed gives no second label", async () => {
  writeTrace(area.box, [traceLine()]);
  await sync();
  area.writeConfig({ homes: [{ home: area.box, project: "renamed" }] });
  await sync();
  assert.deepEqual(area.labels().map((label) => label.project), ["container"]);
});

test("two lines equal in every field of a label give one, and two that differ in one give two", async () => {
  writeTrace(area.home, [
    traceLine({ author: "one" }), traceLine({ author: "two" }), traceLine({ role: "reviewer" }),
  ]);
  await sync();
  assert.deepEqual(area.labels().map((label) => label.role).sort(), ["implementer", "reviewer"]);
});

test("the same line in the traces of two homes gives two labels", async () => {
  writeTrace(area.home, [traceLine()]);
  writeTrace(area.box, [traceLine()]);
  await sync();
  assert.deepEqual(area.labels().map((label) => label.home).sort(), [area.box, area.home].sort());
});

test("labels stay when the trace is removed, and a new trace in its place is read from its start", async () => {
  const path = writeTrace(area.home, [traceLine()]);
  await sync();
  rmSync(path);
  await sync();
  assert.equal(area.labels().length, 1);
  writeTrace(area.home, [traceLine({ unit: "0002-b" })]);
  await sync();
  assert.deepEqual(area.labels().map((label) => label.unit).sort(), ["0001-export", "0002-b"]);
});

test("restore-archive brings the labels into an empty store, and a sync then stores none again", async () => {
  writeTrace(area.home, [traceLine(), traceLine({ role: "reviewer" })]);
  await sync();
  const before = area.labels();
  rmSync(join(area.dataDir, "state.sqlite"), { force: true });
  rmSync(join(area.dataDir, "state.sqlite-wal"), { force: true });
  rmSync(join(area.dataDir, "state.sqlite-shm"), { force: true });
  const store = new LocalStore();
  try {
    const restored = store.importArchive().labels;
    assert.equal(restored.restored, 2);
    assert.equal(store.importArchive().labels.present, 2);
  } finally {
    store.close();
  }
  assert.deepEqual(area.labels(), before);
  assert.deepEqual((await sync()).labels, { new: 0, unchanged: 2 });
  assert.equal(area.archived("labels").length, 2);
});

test("compact-archive keeps the labels, one line each", async () => {
  writeTrace(area.home, [traceLine()]);
  await sync();
  const [line] = area.archived("labels");
  appendFileSync(join(area.dataDir, "labels", "2026-12-02.jsonl"), `${JSON.stringify(line)}\n`);
  const store = new LocalStore();
  try {
    const compacted = store.compactArchive().labels;
    assert.equal(compacted.removed, 1);
  } finally {
    store.close();
  }
  assert.equal(area.archived("labels").length, 1);
});

test("a line that gave no label of its own gives none later either, also after restore-archive", async () => {
  writeTrace(area.box, [traceLine({ project: "/work" }), traceLine({ project: "/work/sub" })]);
  await sync();
  area.writeConfig({ homes: [{ home: area.box, project: "renamed" }] });
  await sync();
  assert.deepEqual(area.labels().map((label) => label.project), ["container"]);

  for (const suffix of ["", "-wal", "-shm"]) rmSync(join(area.dataDir, `state.sqlite${suffix}`), { force: true });
  const store = new LocalStore();
  try {
    store.compactArchive();
    const restored = store.importArchive().labels;
    assert.deepEqual([restored.labels, restored.restored], [1, 1]);
  } finally {
    store.close();
  }
  assert.deepEqual((await sync()).labels, { new: 0, unchanged: 2 });
  assert.deepEqual(area.labels().map((label) => label.project), ["container"]);
});

test("a trace of 150,000 lines gives its labels", async () => {
  const line = JSON.stringify(traceLine());
  writeTrace(area.home, [Array(150_000).fill(line).join("\n")]);
  assert.deepEqual((await sync()).labels, { new: 1, unchanged: 149_999 });
});

test("the labels of one trace stay when storing those of a later one fails", async (context) => {
  writeTrace(area.home, [traceLine()]);
  writeTrace(area.box, [traceLine({ unit: "0002-box" })]);
  const real = LocalStore.prototype.recordLabel;
  context.mock.method(LocalStore.prototype, "recordLabel", function (label) {
    if (label.unit === "0002-box") throw new Error("disk full");
    return real.call(this, label);
  });
  await assert.rejects(sync(), /disk full/);
  assert.deepEqual(area.labels().map((label) => label.unit), ["0001-export"]);
});

test("every label queued for shipping is handed out, also past 100,000", () => {
  const store = new LocalStore();
  try {
    store.transaction(() => {
      for (let number = 0; number <= 100_000; number++) {
        store.recordLabel({
          harness: "claude-code", device: "testdev", home: area.home, session_id: `s${number}`,
          ts: "2026-12-02T10:00:00Z", project: "/p", unit: "0001-a", variant: null, role: "reviewer",
          logged_project: "/p",
        });
      }
    });
    assert.equal(store.unsyncedLabels().length, 100_001);
  } finally {
    store.close();
  }
});

test("an archive saved before a home's project changed restores no second label for a line", async () => {
  writeTrace(area.box, [traceLine()]);
  await sync();
  const shard = join(area.dataDir, "labels", "2026-12-02.jsonl");
  const saved = readFileSync(shard, "utf8");
  for (const suffix of ["", "-wal", "-shm"]) rmSync(join(area.dataDir, `state.sqlite${suffix}`), { force: true });
  rmSync(shard);
  area.writeConfig({ homes: [{ home: area.box, project: "renamed" }] });
  await sync();
  writeFileSync(shard, saved);
  const store = new LocalStore();
  try {
    assert.equal(store.importArchive().labels.restored, 0);
  } finally {
    store.close();
  }
  assert.deepEqual(area.labels().map((label) => label.project), ["renamed"]);
});
