// traces.test.js: which session traces are read and what each gives (unit 0022).

import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { TRACE_PATH, inProcessArea, traceLine, writeTrace } from "./helpers.js";

const area = inProcessArea();
after(area.cleanup);
beforeEach(() => area.wipe());

const { tracesOf, readTrace } = await import("../src/traces.js");

const config = (over = {}) => ({ homes: [{ home: area.box, project: "container" }], ...over });
const read = (trace, options) => readTrace(trace, { device: "testdev", detectRoot: true, ...options });
const own = () => tracesOf(config())[0];
const extra = () => tracesOf(config())[1];
const tracePath = (home) => join(home, ...TRACE_PATH);

test("the user's own trace first, then one per home, each with where its trace lies", () => {
  const second = join(area.root, "second");
  mkdirSync(second, { recursive: true });
  const traces = tracesOf(config({ homes: [{ home: area.box }, { home: second }] }));
  assert.deepEqual(traces.map((trace) => trace.home), [area.home, area.box, second]);
  assert.deepEqual(traces.map((trace) => trace.path), [area.home, area.box, second].map(tracePath));
});

test("a home listed that is the user's own is read once, as the user's own", () => {
  const link = join(area.root, "link-to-user");
  rmSync(link, { force: true });
  symlinkSync(area.home, link);
  const traces = tracesOf(config({ homes: [{ home: area.home }, { home: link }] }));
  assert.equal(traces.length, 1);
});

test("a home without a trace, and one that does not exist, is no error", async () => {
  for (const trace of tracesOf(config({ homes: [{ home: area.box }, { home: join(area.root, "gone") }] }))) {
    assert.deepEqual(await read(trace), { state: "absent", labels: [], leftOut: {} });
  }
});

test("a line gives a label with its device and home", async () => {
  writeTrace(area.home, [traceLine({ variant: "opus" })]);
  const { state, labels } = await read(own());
  assert.equal(state, "read");
  assert.deepEqual(labels, [{
    harness: "claude-code", device: "testdev", home: area.home, session_id: "sess1", ts: "2026-12-02T10:00:00Z",
    project: "/p", unit: "0001-export", variant: "opus", role: "implementer", logged_project: "/p",
  }]);
});

test("the project of the user's own line is resolved to its repository root, unless detectRoot is false", async () => {
  const repository = join(area.root, "repo");
  mkdirSync(join(repository, ".git"), { recursive: true });
  mkdirSync(join(repository, "sub"), { recursive: true });
  writeTrace(area.home, [traceLine({ project: join(repository, "sub") })]);
  assert.equal((await read(own())).labels[0].project, repository);
  const plain = await read(own(), { detectRoot: false });
  assert.equal(plain.labels[0].project, join(repository, "sub"));
});

test("the project of an extra home's line is the home's, whatever the line says", async () => {
  writeTrace(area.box, [traceLine({ project: area.home })]);
  const [label] = (await read(extra())).labels;
  assert.equal(label.project, "container");
  assert.equal(label.logged_project, area.home);
  assert.equal(label.home, area.box);
});

test("lines after a bad one are read, and each left out line is counted by its reason", async () => {
  writeTrace(area.home, [
    "not json", traceLine({ version: 2 }), traceLine({ role: null }), traceLine({ harness: "copilot" }),
    traceLine({ session: "after" }),
  ]);
  const { labels, leftOut } = await read(own());
  assert.deepEqual(labels.map((label) => label.session_id), ["after"]);
  assert.deepEqual(leftOut, {
    "not of the contract's form": 1, "another version": 1, "no role": 1, "unknown harness": 1,
  });
});

test("a last line without a line feed is left, and read once it has one", async () => {
  const path = writeTrace(area.home, [traceLine()]);
  appendFileSync(path, JSON.stringify(traceLine({ session: "late" })));
  const first = await read(own());
  assert.equal(first.labels.length, 1);
  assert.deepEqual(first.leftOut, {});
  appendFileSync(path, "\n");
  assert.equal((await read(own())).labels.length, 2);
});

test("a trace of an extra home that is a symbolic link out of its home, or a directory, or a FIFO, is refused",
  async () => {
    const outside = writeTrace(area.home, [traceLine()]);
    const path = tracePath(area.box);
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(outside, path);
    assert.deepEqual(await read(extra()), { state: "refused", labels: [], leftOut: {} });

    rmSync(path);
    symlinkSync(join(area.root, "nowhere"), path);
    assert.equal((await read(extra())).state, "refused");

    rmSync(path);
    mkdirSync(path);
    assert.equal((await read(extra())).state, "refused");

    rmSync(path, { recursive: true });
    assert.equal(spawnSync("mkfifo", [path]).status, 0);
    assert.equal((await read(extra())).state, "refused");
  });

test("the user's own trace may be a symbolic link, and throws when it is not a regular file", async () => {
  const elsewhere = join(area.root, "elsewhere.jsonl");
  writeFileSync(elsewhere, `${JSON.stringify(traceLine())}\n`);
  const path = tracePath(area.home);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(elsewhere, path);
  assert.equal((await read(own())).labels.length, 1);

  rmSync(path);
  assert.equal(spawnSync("mkfifo", [path]).status, 0);
  await assert.rejects(read(own()));
});

test("a trace that cannot be read throws", { skip: process.getuid?.() === 0 && "root reads any file" }, async () => {
  const path = writeTrace(area.home, [traceLine()]);
  chmodSync(path, 0o000);
  await assert.rejects(read(own()), /EACCES/);
  chmodSync(path, 0o600);
  chmodSync(dirname(path), 0o000);
  try {
    await assert.rejects(read(own()), /EACCES/);
  } finally {
    chmodSync(dirname(path), 0o700);
  }
});

test("a line of an extra home beyond the bounds gives no label, and the user's own is not held to them", async () => {
  const beyond = [
    { session: "s".repeat(201) }, { unit: "u".repeat(501) }, { variant: "v".repeat(501) },
    { role: "r".repeat(501) }, { project: `/${"p".repeat(4096)}` }, { time: "1999-12-31T23:59:59Z" },
    { time: "2100-01-01T00:00:00Z" },
  ];
  writeTrace(area.box, beyond.map((over) => traceLine(over)));
  writeTrace(area.home, beyond.map((over) => traceLine(over)));
  const refused = await read(extra());
  assert.deepEqual(refused.labels, []);
  assert.deepEqual(refused.leftOut, { "outside the bounds": beyond.length });
  assert.equal((await read(own())).labels.length, beyond.length);

  const within = [{ session: "é".repeat(100) }, { unit: "u".repeat(500) }, { time: "2099-12-31T23:59:59Z" }];
  writeTrace(area.box, within.map((over) => traceLine(over)));
  assert.equal((await read(extra())).labels.length, within.length);
});

test("an empty trace that cannot be read throws too", { skip: process.getuid?.() === 0 && "root reads any file" },
  async () => {
    for (const trace of [own(), extra()]) {
      const path = writeTrace(trace.own ? area.home : area.box, []);
      chmodSync(path, 0o000);
      await assert.rejects(read(trace), /EACCES/);
      chmodSync(path, 0o600);
    }
  });

test("a link to nothing in place of the user's own trace throws", async () => {
  const path = tracePath(area.home);
  mkdirSync(dirname(path), { recursive: true });
  symlinkSync(join(area.root, "nowhere"), path);
  await assert.rejects(read(own()), /ENOENT/);
});
