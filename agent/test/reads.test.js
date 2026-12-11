// reads.test.js: what a run reads (feature 0012): the read record, its paths, the classifiers of Claude Code's and
// OpenCode's read results, the extraction of reads from both sources and their storage.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import {
  appendFileSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { READ_FIELD_ORDER, estimateTokens, makeRead, readDay, readKey } from "../src/record.js";
import { relativePath, rootOf } from "../src/reads-path.js";
import { scanRecord } from "../src/sources/claude-code-reads.js";
import { classifyReadPart } from "../src/sources/opencode-reads.js";
import { LocalStore } from "../src/local-store.js";
import { readAppendedLines } from "../src/sources/appended-lines.js";
import { PostgresSink } from "../src/sink-postgres.js";
import { extractClaudeCode } from "../src/sources/claude-code.js";
import { extractOpenCode } from "../src/sources/opencode.js";
import { wellFormedRead } from "../src/homes.js";
import { ccReadCall, ccReadResult, oc1ReadPart, oc2ReadPart, ocData1, ocData2, openCodeDb,
  scratch } from "./helpers.js";

const TMP = [];
const mkTmp = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "harness-usage-reads-")));
  TMP.push(dir);
  return dir;
};
after(() => {
  for (const dir of TMP) rmSync(dir, { recursive: true, force: true });
});

async function collect(generator) {
  const out = [];
  for await (const item of generator) out.push(item);
  return out;
}
const readsOf = (items) => items.filter((item) => item.kind === "read");
const eventsOf = (items) => items.filter((item) => item.kind !== "read");

// --- the read record -----------------------------------------------------------

const partialRead = (over = {}) => ({
  harness: "claude-code", device: "d", session_id: "s1", call_id: "c1", run: "s1", role: null,
  ts: "2026-09-01T10:00:05Z", project: "/p", path: "a.md", whole: true, chars: 9, ...over,
});

test("makeRead holds the fields of READ_FIELD_ORDER and estimates tokens from characters, rounding up", () => {
  const read = makeRead(partialRead());
  assert.deepEqual(Object.keys(read), READ_FIELD_ORDER);
  assert.deepEqual([read.chars, read.tokens, read.ts, read.role], [9, 3, "2026-09-01T10:00:05.000Z", null]);
  assert.equal(estimateTokens(0), 0);
  assert.equal(estimateTokens(1), 1);
  assert.equal(estimateTokens(4), 1);
  assert.equal(estimateTokens(5), 2);
});

test("the key of a read is the harness, the session and the call, and its day that of its time", () => {
  const read = makeRead(partialRead());
  assert.equal(readKey(read), JSON.stringify(["claude-code", "s1", "c1"]));
  assert.equal(readDay(read), "2026-09-01");
});

// --- paths ---------------------------------------------------------------------

test("rootOf is the repository root of a directory, and the directory itself with root detection off", () => {
  const dir = mkTmp();
  mkdirSync(join(dir, "repo", ".git"), { recursive: true });
  mkdirSync(join(dir, "repo", "sub"), { recursive: true });
  assert.equal(rootOf(join(dir, "repo", "sub"), true), join(dir, "repo"));
  assert.equal(rootOf(join(dir, "repo", "sub"), false), join(dir, "repo", "sub"));
  assert.equal(rootOf(null, true), null);
});

test("relativePath is relative inside the base, absolute outside it, and resolves against a session directory", () => {
  assert.equal(relativePath("/p", "/p/a/b.md"), "a/b.md");
  assert.equal(relativePath("/p", "/q/b.md"), "/q/b.md");
  assert.equal(relativePath("/p", "/pp/b.md"), "/pp/b.md");
  assert.equal(relativePath("/p", "/p/../q/b.md"), "/q/b.md");
  assert.equal(relativePath("/p", "a/b.md", "/p/sub"), "sub/a/b.md");
  assert.equal(relativePath(null, "/q/b.md"), "/q/b.md");
});

// --- Claude Code: the classifier -----------------------------------------------

function scanAll(records) {
  const pending = {};
  return records.flatMap((record) => scanRecord(record, pending));
}

test("CC: a text result of a file is a read, whole when no range was asked and all lines came back", () => {
  const [outcome] = scanAll([ccReadCall("t1"), ccReadResult("t1")]);
  assert.equal(outcome.outcome, "read");
  assert.deepEqual(
    [outcome.call_id, outcome.session_id, outcome.path, outcome.whole, outcome.chars, outcome.ts, outcome.cwd],
    ["t1", "sess1", "/p/a.md", true, 18, "2026-09-01T10:00:05Z", "/p"],
  );
});

test("CC: a read that asked for a range is not whole, though it returned the whole file", () => {
  for (const input of [{ file_path: "/p/a.md", offset: 1 }, { file_path: "/p/a.md", limit: 100 },
    { file_path: "/p/a.md", pages: "1" }]) {
    assert.equal(scanAll([ccReadCall("t1", input), ccReadResult("t1")])[0].whole, false);
  }
});

test("CC: a file longer than what came back, or starting after line 1, is not whole", () => {
  assert.equal(scanAll([ccReadCall("t1"), ccReadResult("t1", { numLines: 1, totalLines: 2 })])[0].whole, false);
  assert.equal(scanAll([ccReadCall("t1"), ccReadResult("t1", { startLine: 3 })])[0].whole, false);
});

test("CC: characters are counted in code points", () => {
  assert.equal(scanAll([ccReadCall("t1"), ccReadResult("t1", { content: "a😀b" })])[0].chars, 3);
});

test("CC: failed, image, pdf and unrecognised results are classified, and a call without a result is pending", () => {
  const failed = ccReadResult("t1", {}, { toolUseResult: "Error: no such file" });
  failed.message.content[0].is_error = true;
  const image = ccReadResult("t2", {}, { toolUseResult: { type: "image", file: { base64: "x" } } });
  const pdf = ccReadResult("t3", {}, { toolUseResult: { type: "pdf", file: {} } });
  const parts = ccReadResult("t4", {}, { toolUseResult: { type: "parts", file: {} } });
  const strange = ccReadResult("t5", {}, { toolUseResult: { type: "text", file: { filePath: "/p/a.md" } } });
  const calls = ["t1", "t2", "t3", "t4", "t5", "t6"].map((id) => ccReadCall(id));
  const outcomes = scanAll([...calls, failed, image, pdf, parts, strange]);
  assert.deepEqual(
    outcomes.map((outcome) => [outcome.call_id, outcome.outcome]),
    [["t1", "failed"], ["t2", "image"], ["t3", "pdf"], ["t4", "pdf"], ["t5", "unrecognised"]],
  );
});

test("CC: records of api-request-blob and results of other tools are not results of a read", () => {
  const pending = {};
  scanRecord(ccReadCall("t1"), pending);
  assert.deepEqual(scanRecord({ type: "api-request-blob", message: { content: [{ tool_use_id: "t1",
    type: "tool_result" }] } }, pending), []);
  const bash = ccReadCall("b1");
  bash.message.content[0].name = "Bash";
  assert.deepEqual(scanAll([bash, ccReadResult("b1")]), []);
  assert.deepEqual(Object.keys(pending), ["t1"]);
});

// --- Claude Code: extraction ---------------------------------------------------

function ccScratch() {
  const dir = mkTmp();
  const root = join(dir, "cc");
  mkdirSync(join(root, "proj", "sess1", "subagents"), { recursive: true });
  const store = new LocalStore({ dataDir: join(dir, "data") });
  return { dir, root, store, config: { sources: { "claude-code": { root } }, homes: [] }, main: join(root, "proj",
    "sess1.jsonl") };
}
const lines = (records) => records.map((record) => JSON.stringify(record) + "\n").join("");

test("CC: a read is yielded with its run, role and a path relative to the project, beside the usage event",
  async () => {
  const fixture = ccScratch();
  writeFileSync(
    fixture.main,
    lines([{ type: "agent-setting", agentSetting: "implementer" }, ccReadCall("t1", { file_path: "/p/sub/a.md" }),
      ccReadResult("t1", { filePath: "/p/sub/a.md" }), ccReadCall("t2", { file_path: "/etc/hosts" }),
      ccReadResult("t2", { filePath: "/etc/hosts" })]),
  );
  const items = await collect(extractClaudeCode({ store: fixture.store, config: fixture.config }));
  assert.equal(eventsOf(items).length, 2);
  assert.deepEqual(
    readsOf(items).map((row) => [row.harness, row.session_id, row.call_id, row.run, row.role, row.project, row.path,
      row.whole, row.chars]),
    [
      ["claude-code", "sess1", "t1", "sess1", "implementer", "/p", "sub/a.md", true, 18],
      ["claude-code", "sess1", "t2", "sess1", "implementer", "/p", "/etc/hosts", true, 18],
    ],
  );
});

test("CC: a call and its result in two syncs give one read, and a cd does not make later paths absolute", async () => {
  const fixture = ccScratch();
  writeFileSync(fixture.main, lines([ccReadCall("t1")]));
  assert.deepEqual(readsOf(await collect(extractClaudeCode({ store: fixture.store, config: fixture.config }))), []);
  appendFileSync(fixture.main, lines([ccReadResult("t1", {}, { cwd: "/p/deeper" })]));
  const reads = readsOf(await collect(extractClaudeCode({ store: fixture.store, config: fixture.config })));
  assert.deepEqual(reads.map((row) => [row.call_id, row.path]), [["t1", "a.md"]]);
  assert.equal(readsOf(await collect(extractClaudeCode({ store: fixture.store, config: fixture.config }))).length, 0);
});

test("CC: a subagent's reads carry its run and role", async () => {
  const fixture = ccScratch();
  const sub = join(fixture.root, "proj", "sess1", "subagents");
  writeFileSync(join(sub, "agent-a1.jsonl"), lines([ccReadCall("t1"), ccReadResult("t1")]));
  writeFileSync(join(sub, "agent-a1.meta.json"), JSON.stringify({ agentType: "reviewer" }));
  const [read] = readsOf(await collect(extractClaudeCode({ store: fixture.store, config: fixture.config })));
  assert.deepEqual([read.session_id, read.run, read.role], ["sess1", "a1", "reviewer"]);
});

test("CC: a home's read is filed under the home's project with a path relative to its container directory",
  async () => {
  const dir = mkTmp();
  const home = join(dir, "home");
  const projects = join(home, ".claude", "projects", "proj");
  mkdirSync(projects, { recursive: true });
  writeFileSync(
    join(projects, "sess1.jsonl"),
    lines([
      ccReadCall("t1", { file_path: "/work/a.md" }, { cwd: "/work" }),
      ccReadResult("t1", { filePath: "/work/a.md" }, { cwd: "/work/agent" }),
      ccReadCall("t2", { file_path: "/work/b.md" }, { cwd: "/work" }),
      ccReadResult("t2", { filePath: "/work/b.md", numLines: "x" }, { cwd: "/work" }),
    ]),
  );
  const config = { sources: { "claude-code": { root: join(dir, "none") } }, homes: [{ home, project: "container" }],
    project: { detectRoot: false } };
  const items = await collect(extractClaudeCode({ store: new LocalStore({ dataDir: join(dir, "d") }), config }));
  assert.deepEqual(readsOf(items).map((row) => [row.call_id, row.project, row.path]), [["t1", "container", "a.md"]]);
});

test("wellFormedRead refuses oversized, NUL-holding and out-of-range fields", () => {
  const good = { ...partialRead(), chars: 10 };
  assert.equal(wellFormedRead(good), true);
  for (const bad of [
    { call_id: "c".repeat(201) }, { run: "r".repeat(201) }, { role: "x".repeat(501) }, { path: "a\u0000b" },
    { path: "p".repeat(4097) }, { chars: -1 }, { chars: 1e10 }, { chars: 1.5 }, { whole: "yes" },
    { ts: "1999-01-01T00:00:00Z" }, { ts: "2101-01-01T00:00:00Z" },
  ]) {
    assert.equal(wellFormedRead({ ...good, ...bad }), false, JSON.stringify(bad));
  }
});

// --- OpenCode: the classifier --------------------------------------------------

test("OpenCode 1.x: a completed file output is a read, whole without a range and without truncation", () => {
  const result = classifyReadPart("v1", oc1ReadPart("c1"), "c1");
  assert.equal(result.outcome, "read");
  assert.deepEqual(
    [result.read.call_id, result.read.path, result.read.whole, result.read.chars, result.read.ts],
    ["c1", "/p/a.md", true, oc1ReadPart("c1").state.output.length, 1795000001000],
  );
});

test("OpenCode 1.x: a range or a truncated result is not whole", () => {
  assert.equal(classifyReadPart("v1", oc1ReadPart("c1", {}, { input: { filePath: "/p/a.md", offset: 1 } }),
    "c1").read.whole, false);
  assert.equal(classifyReadPart("v1", oc1ReadPart("c1", {}, { input: { filePath: "/p/a.md", limit: 5 } }),
    "c1").read.whole, false);
  assert.equal(classifyReadPart("v1", oc1ReadPart("c1", {}, { metadata: { truncated: true } }), "c1").read.whole,
    false);
  assert.equal(classifyReadPart("v1", oc1ReadPart("c1", {}, { metadata: {} }), "c1").read.whole, false);
});

test("OpenCode 1.x: error, pending, directory, attachment and unrecognised parts", () => {
  const outcome = (state) => classifyReadPart("v1", oc1ReadPart("c1", {}, state), "c1").outcome;
  assert.equal(outcome({ status: "error", output: undefined }), "failed");
  assert.equal(outcome({ status: "running" }), "pending");
  assert.equal(outcome({ status: "pending" }), "pending");
  assert.equal(outcome({ output: "<path>/p</path>\n<type>directory</type>\n<entries></entries>" }), "directory");
  assert.equal(outcome({ attachments: [{ type: "file" }], output: "Image read successfully" }), "image");
  assert.equal(outcome({ output: "PDF read successfully" }), "pdf");
  assert.equal(outcome({ output: "something else" }), "unrecognised");
  assert.equal(outcome({ output: 5 }), "unrecognised");
});

test("OpenCode 2.x: text starting with 'Read file ' is a read, 'Read directory ' a directory, a file part an image",
  () => {
  const result = classifyReadPart("v2", oc2ReadPart("c1"), "c1");
  assert.equal(result.outcome, "read");
  assert.deepEqual([result.read.call_id, result.read.path, result.read.whole, result.read.ts], ["c1", "a.md", true,
    1795000001000]);
  assert.equal(result.read.chars, "Read file a.md, lines 1-1\n1: hello".length);
  assert.equal(classifyReadPart("v2", oc2ReadPart("c1", {}, { content: [{ type: "text", text: "Read directory x" }] }),
    "c1").outcome, "directory");
  assert.equal(classifyReadPart("v2", oc2ReadPart("c1", {}, { content: [{ type: "file", mime: "image/png" }] }),
    "c1").outcome, "image");
  assert.equal(classifyReadPart("v2", oc2ReadPart("c1", {}, { status: "error", content: [] }), "c1").outcome, "failed");
  assert.equal(classifyReadPart("v2", oc2ReadPart("c1", {}, { status: "running" }), "c1").outcome, "pending");
  assert.equal(classifyReadPart("v2", oc2ReadPart("c1", {}, { content: [{ type: "text", text: "nope" }] }),
    "c1").outcome, "unrecognised");
  assert.equal(classifyReadPart("v2", oc2ReadPart("c1", {}, { input: { path: "a.md", offset: 2 } }), "c1").read.whole,
    false);
});

// --- OpenCode: extraction ------------------------------------------------------

const ocConfig = (db, extra = {}) => ({ sources: { opencode: { db } }, homes: [], ...extra });
const ocStore = (dir) => new LocalStore({ dataDir: join(dir, "d") });
const message = (id, session, time) => ({ id, session_id: session, time_created: time, time_updated: time,
  data: ocData1() });

test("OpenCode 1.x: a read part is yielded under its session's directory, run and role", async () => {
  const dir = mkTmp();
  const path = openCodeDb(join(dir, "oc.db"), {
    sessions: [{ id: "ses_a", directory: "/p" }],
    messages: [message("m1", "ses_a", 1)],
    parts: [
      { id: "p1", session_id: "ses_a", time_updated: 5, data: oc1ReadPart("c1") },
      { id: "p2", session_id: "ses_a", time_updated: 6, data: oc1ReadPart("c2", {}, { status: "running" }) },
      { id: "p3", session_id: "ses_a", time_updated: 7, data: { type: "tool", tool: "bash", callID: "c3", state: {} } },
    ],
  });
  const items = await collect(extractOpenCode({ store: ocStore(dir), config: ocConfig(path) }));
  assert.deepEqual(
    readsOf(items).map((row) => [row.harness, row.session_id, row.call_id, row.run, row.role, row.project, row.path,
      row.whole]),
    [["opencode", "ses_a", "c1", "ses_a", "build", "/p", "a.md", true]],
  );
});

test("OpenCode: a call completed after a sync is recorded by the next", async () => {
  const dir = mkTmp();
  const path = openCodeDb(join(dir, "oc.db"), {
    sessions: [{ id: "ses_a", directory: "/p" }],
    messages: [message("m1", "ses_a", 1)],
    parts: [{ id: "p2", session_id: "ses_a", time_updated: 6, data: oc1ReadPart("c2", {}, { status: "running" }) }],
  });
  const store = ocStore(dir);
  assert.equal(readsOf(await collect(extractOpenCode({ store, config: ocConfig(path) }))).length, 0);
  const db = new DatabaseSync(path);
  db.prepare("UPDATE part SET data = ?, time_updated = 9 WHERE id = 'p2'").run(JSON.stringify(oc1ReadPart("c2")));
  db.close();
  assert.deepEqual(readsOf(await collect(extractOpenCode({ store, config: ocConfig(path) }))).map((row) => row.call_id),
    ["c2"]);
});

test("OpenCode 2.x: a session_part is yielded, and a converted database gives one read per call", async () => {
  const dir = mkTmp();
  const path = openCodeDb(join(dir, "oc.db"), {
    v1: true,
    v2: true,
    sessions: [{ id: "ses_a", directory: "/p" }],
    sessionsV2: [{ id: "ses_a", directory: "/p" }, { id: "ses_b", directory: "/p" }],
    messages: [message("m1", "ses_a", 1)],
    messagesV2: [{ id: "m9", session_id: "ses_b", time_created: 2, time_updated: 2, data: ocData2() }],
    parts: [{ id: "p1", session_id: "ses_a", time_updated: 5, data: oc1ReadPart("c1", {},
      { input: { filePath: "/p/a.md" } }) }],
    partsV2: [
      { session_id: "ses_a", call_id: "c1", time_updated: 6, data: oc2ReadPart("c1") },
      { session_id: "ses_b", call_id: "c9", time_updated: 7, data: oc2ReadPart("c9") },
    ],
  });
  const reads = readsOf(await collect(extractOpenCode({ store: ocStore(dir), config: ocConfig(path) })));
  assert.deepEqual(reads.map((row) => [row.call_id, row.session_id, row.path]).sort(), [["c1", "ses_a", "a.md"], ["c9",
    "ses_b",
    "a.md"]]);
});

test("OpenCode: a home's read is filed under the home's project, a malformed one is dropped", async () => {
  const dir = mkTmp();
  const home = join(dir, "home");
  mkdirSync(join(home, ".local", "share", "opencode"), { recursive: true });
  openCodeDb(join(home, ".local", "share", "opencode", "opencode.db"), {
    sessions: [{ id: "ses_a", directory: "/work" }],
    messages: [message("m1", "ses_a", 1)],
    parts: [
      { id: "p1", session_id: "ses_a", time_updated: 5, data: oc1ReadPart("c1", {},
        { input: { filePath: "/work/a.md" } }) },
      { id: "p2", session_id: "ses_a", time_updated: 6, data: oc1ReadPart("c2", {},
        { input: { filePath: "/work/b\u0000.md" } }) },
      { id: "p3", session_id: "ses_a", time_updated: 7, data: "not json" },
    ],
  });
  const config = ocConfig(join(dir, "none.db"), { homes: [{ home, project: "container" }],
    project: { detectRoot: false } });
  const reads = readsOf(await collect(extractOpenCode({ store: ocStore(dir), config })));
  assert.deepEqual(reads.map((row) => [row.call_id, row.project, row.path]), [["c1", "container", "a.md"]]);
});

// --- storage -------------------------------------------------------------------

const readsArchive = (dataDir) =>
  readdirSync(join(dataDir, "reads")).flatMap((file) => readFileSync(join(dataDir, "reads", file),
    "utf8").split("\n").filter(Boolean));

test("a read is recorded once over a re-record, and archived once", () => {
  const dir = mkTmp();
  const store = new LocalStore({ dataDir: join(dir, "d") });
  assert.equal(store.recordRead(partialRead()), "new");
  assert.equal(store.recordRead(partialRead()), "unchanged");
  assert.equal(store.hasRead(readKey(partialRead())), true);
  assert.equal(store.hasRead("nope"), false);
  assert.equal(readsArchive(join(dir, "d")).length, 1);
  assert.equal(store.recordRead(partialRead({ whole: false })), "changed");
  assert.equal(readsArchive(join(dir, "d")).length, 2);
  const pending = store.unsyncedReads();
  assert.equal(pending.length, 1);
  store.markReadsSynced(pending.map((entry) => entry.pk));
  assert.equal(store.unsyncedReads().length, 0);
  assert.equal(store.recordRead(partialRead({ whole: false })), "unchanged");
  assert.equal(store.unsyncedReads().length, 0);
  store.close();
});

test("restore-archive restores the reads and compact-archive keeps the last line of each", () => {
  const dir = mkTmp();
  const data = join(dir, "d");
  const store = new LocalStore({ dataDir: data });
  store.recordRead(partialRead());
  store.recordRead(partialRead({ whole: false }));
  store.recordRead(partialRead({ call_id: "c2" }));
  assert.equal(store.compactArchive().reads.removed, 1);
  store.close();
  rmSync(join(data, "state.sqlite"));
  const restored = new LocalStore({ dataDir: data });
  const result = restored.importArchive();
  assert.equal(result.reads.restored, 2);
  assert.equal(restored.hasRead(readKey(partialRead({ call_id: "c2" }))), true);
  assert.equal(restored.unsyncedReads().length, 2);
  restored.close();
});

test("sync records the reads of a transcript once, and a second sync records nothing new", () => {
  const fixture = scratch();
  try {
    fixture.writeConfig({ sources: { junie: { enabled: false }, codex: { enabled: false },
      antigravity: { enabled: false } } });
    fixture.writeTranscript([ccReadCall("t1"), ccReadResult("t1")]);
    assert.equal(fixture.run("sync", "--no-ship").code, 0);
    const db = new DatabaseSync(join(fixture.dataDir, "state.sqlite"), { readOnly: true });
    const stored = db.prepare("SELECT payload FROM outbox_read").all().map((row) => JSON.parse(row.payload));
    db.close();
    assert.deepEqual(stored.map((row) => [row.harness, row.device, row.call_id, row.path, row.whole, row.chars,
      row.tokens]), [
      ["claude-code", "testdev", "t1", "a.md", true, 18, 5],
    ]);
    const lines = readsArchive(fixture.dataDir);
    assert.equal(lines.length, 1);
    assert.equal(fixture.run("sync", "--no-ship").code, 0);
    assert.equal(readsArchive(fixture.dataDir).length, 1);
    assert.equal(fixture.run("backfill", "--no-ship").code, 0);
    assert.equal(readsArchive(fixture.dataDir).length, 1);
  } finally {
    fixture.cleanup();
  }
});

// --- findings of the review of 15c65cf --------------------------------------------

test("two calls whose ids only differ in where the session ends and the call begins are two reads", () => {
  const dir = mkTmp();
  const store = new LocalStore({ dataDir: join(dir, "d") });
  assert.equal(store.recordRead(partialRead({ harness: "opencode", session_id: "ses_a", call_id: "bc" })), "new");
  assert.equal(store.recordRead(partialRead({ harness: "opencode", session_id: "ses_ab", call_id: "c" })), "new");
  assert.equal(store.unsyncedReads().length, 2);
  assert.equal(store.compactArchive().reads.linesAfter, 2);
  store.close();
});

test("two stores on one data directory recording the same read leave one row and one archive line", () => {
  const dir = mkTmp();
  const first = new LocalStore({ dataDir: join(dir, "d") });
  const second = new LocalStore({ dataDir: join(dir, "d") });
  assert.equal(first.recordRead(partialRead()), "new");
  assert.equal(second.recordRead(partialRead()), "unchanged");
  assert.equal(first.recordRead(partialRead({ call_id: "c2" })), "new");
  assert.equal(second.recordRead(partialRead({ call_id: "c2" })), "unchanged");
  assert.equal(readsArchive(join(dir, "d")).length, 2);
  assert.equal(second.unsyncedReads().length, 2);
  first.close();
  second.close();
});

test("CC: a transcript rewritten shorter does not keep the previous role, directory or pending calls", async () => {
  const fixture = ccScratch();
  const config = { ...fixture.config, project: { detectRoot: false } };
  writeFileSync(
    fixture.main,
    lines([{ type: "agent-setting", agentSetting: "planner" }, ccReadCall("t1"), ccReadCall("t2"), ccReadCall("t3")]),
  );
  await collect(extractClaudeCode({ store: fixture.store, config }));
  writeFileSync(fixture.main, lines([ccReadCall("n1", { file_path: "/new/a.md" }, { cwd: "/new" }),
    ccReadResult("n1", { filePath: "/new/a.md" }, { cwd: "/new" })]));
  const items = await collect(extractClaudeCode({ store: fixture.store, config }));
  assert.deepEqual(
    readsOf(items).map((read) => [read.role, read.project, read.path]),
    [[null, "/new", "a.md"]],
  );
});

test("CC: a read is filed under the project its path is relative to, also after a cd below it", async () => {
  const fixture = ccScratch();
  const config = { ...fixture.config, project: { detectRoot: false } };
  writeFileSync(
    fixture.main,
    lines([ccReadCall("t1"), ccReadResult("t1", { filePath: "/p/sub/a.md" }, { cwd: "/p/sub" })]),
  );
  const [read] = readsOf(await collect(extractClaudeCode({ store: fixture.store, config })));
  assert.deepEqual([read.project, read.path], ["/p", "sub/a.md"]);
});

test("OpenCode: a completed 2.x read is kept when the 1.x copy of the call is still running", async () => {
  const dir = mkTmp();
  const path = openCodeDb(join(dir, "oc.db"), {
    v1: true,
    v2: true,
    sessions: [{ id: "ses_a", directory: "/p" }],
    sessionsV2: [{ id: "ses_a", directory: "/p" }],
    messages: [message("m1", "ses_a", 1)],
    parts: [{ id: "p1", session_id: "ses_a", time_updated: 5, data: oc1ReadPart("c1", {}, { status: "running" }) }],
    partsV2: [{ session_id: "ses_a", call_id: "c1", time_updated: 6, data: oc2ReadPart("c1") }],
  });
  const reads = readsOf(await collect(extractOpenCode({ store: ocStore(dir), config: ocConfig(path) })));
  assert.deepEqual(reads.map((read) => read.call_id), ["c1"]);
});

test("OpenCode: a status other than pending, running, completed and error is unrecognised", () => {
  assert.equal(classifyReadPart("v1", oc1ReadPart("c1", {}, { status: "weird" }), "c1").outcome, "unrecognised");
  assert.equal(classifyReadPart("v2", oc2ReadPart("c1", {}, { status: "weird" }), "c1").outcome, "unrecognised");
});

test("OpenCode: a message of a home with a time outside what JavaScript holds does not hide the others", async () => {
  const dir = mkTmp();
  const home = join(dir, "home");
  mkdirSync(join(home, ".local", "share", "opencode"), { recursive: true });
  const dbPath = join(home, ".local", "share", "opencode", "opencode.db");
  openCodeDb(dbPath, {
    sessions: [{ id: "ses_a", directory: "/work" }],
    messages: [message("m1", "ses_a", 1), message("m2", "ses_a", 2)],
  });
  const db = new DatabaseSync(dbPath);
  db.prepare("UPDATE message SET time_created = 9223372036854775807 WHERE id = 'm2'").run();
  db.close();
  const config = ocConfig(join(dir, "none.db"), { homes: [{ home, project: "container" }] });
  const items = await collect(extractOpenCode({ store: ocStore(dir), config }));
  assert.deepEqual(eventsOf(items).map((event) => event.message_id).sort(), ["m1", "m2"]);
});

// --- the Postgres sink, on a pool that records what it is sent ---------------------

function sinkWithPool(rows = []) {
  const sink = new PostgresSink({ postgres: { dsn: "postgres://u:p@127.0.0.1:1/db" } });
  const sent = [];
  const client = { query: async (sql, params) => (sent.push({ sql, params }), { rows }), release() {} };
  sink.pool = { connect: async () => client, query: client.query };
  return { sink, sent };
}

test("upsertReads sends the columns of READ_FIELD_ORDER in batches, replacing a read by its key", async () => {
  const { sink, sent } = sinkWithPool();
  const reads = ["c1", "c2", "c3"].map((callId) => makeRead(partialRead({ call_id: callId })));
  assert.equal(await sink.upsertReads(reads, { batchSize: 2 }), 3);
  assert.equal(sent.length, 2);
  assert.match(sent[0].sql, /ON CONFLICT \(harness, session_id, call_id\)/);
  assert.equal(sent[0].params.length, 2 * READ_FIELD_ORDER.length);
  assert.deepEqual(sent[0].params.slice(0, READ_FIELD_ORDER.length), READ_FIELD_ORDER.map((field) => reads[0][field]));
  assert.equal(sent[1].params.length, READ_FIELD_ORDER.length);
});

test("runsAndReadsSince asks for the runs started at or after the time and for the reads of those runs", async () => {
  const rows = [{ harness: "claude-code" }];
  const { sink, sent } = sinkWithPool(rows);
  const since = new Date("2026-11-01T00:00:00Z");
  assert.deepEqual(await sink.runsAndReadsSince(since), { runs: rows, reads: rows });
  assert.equal(sent.length, 2);
  assert.match(sent[0].sql, /FROM usage_run WHERE started >= \$1/);
  assert.match(sent[1].sql, /JOIN usage_run/);
  assert.deepEqual(sent.map((query) => query.params), [[since], [since]]);
});

test("OpenCode: a completed 1.x copy that is not a read does not hide a usable 2.x copy of the call", async () => {
  const dir = mkTmp();
  const path = openCodeDb(join(dir, "oc.db"), {
    v1: true,
    v2: true,
    sessions: [{ id: "ses_a", directory: "/p" }],
    sessionsV2: [{ id: "ses_a", directory: "/p" }],
    messages: [message("m1", "ses_a", 1)],
    parts: [{ id: "p1", session_id: "ses_a", time_updated: 5, data: oc1ReadPart("c1", {},
      { output: "unknown shape" }) }],
    partsV2: [{ session_id: "ses_a", call_id: "c1", time_updated: 6, data: oc2ReadPart("c1") }],
  });
  const reads = readsOf(await collect(extractOpenCode({ store: ocStore(dir), config: ocConfig(path) })));
  assert.deepEqual(reads.map((read) => read.call_id), ["c1"]);
});

test("the line reader tells a store where it starts, 0 when it discards the cursor", async () => {
  const dir = mkTmp();
  const path = join(dir, "t.jsonl");
  writeFileSync(path, "a\nb\n");
  const started = [];
  const store = {
    getFileCursor: () => ({ inode: 1, offset: 100, size: 100 }),
    setFileCursor: () => {},
    startedFrom: (offset) => started.push(offset),
  };
  await collect(readAppendedLines({ store, path, full: false }));
  assert.deepEqual(started, [0]);
});

test("OpenCode: a home's 1.x copy that is not stored does not hide the 2.x copy of the call", async () => {
  const dir = mkTmp();
  const home = join(dir, "home");
  mkdirSync(join(home, ".local", "share", "opencode"), { recursive: true });
  openCodeDb(join(home, ".local", "share", "opencode", "opencode.db"), {
    v1: true,
    v2: true,
    sessions: [{ id: "ses_a", directory: "/work" }],
    sessionsV2: [{ id: "ses_a", directory: "/work" }],
    messages: [message("m1", "ses_a", 1)],
    parts: [
      {
        id: "p1", session_id: "ses_a", time_updated: 5,
        data: oc1ReadPart("c1", {}, { input: { filePath: "/work/b\u0000.md" } }),
      },
    ],
    partsV2: [{ session_id: "ses_a", call_id: "c1", time_updated: 6, data: oc2ReadPart("c1") }],
  });
  const config = ocConfig(join(dir, "none.db"), { homes: [{ home, project: "container" }] });
  const reads = readsOf(await collect(extractOpenCode({ store: ocStore(dir), config })));
  assert.deepEqual(reads.map((read) => read.call_id), ["c1"]);
});

test("OpenCode: a 1.x copy is stored or not by its filed path, and the 2.x copy follows the same rule", async () => {
  const dir = mkTmp();
  const home = join(dir, "home");
  mkdirSync(join(home, ".local", "share", "opencode"), { recursive: true });
  // The raw path is over 4,096 bytes and is a short relative path once resolved.
  const rawPath = `/work/${"d/../".repeat(900)}a.md`;
  openCodeDb(join(home, ".local", "share", "opencode", "opencode.db"), {
    v1: true,
    v2: true,
    sessions: [{ id: "ses_a", directory: "/work" }],
    sessionsV2: [{ id: "ses_a", directory: "/work" }],
    messages: [message("m1", "ses_a", 1)],
    parts: [
      { id: "p1", session_id: "ses_a", time_updated: 5, data: oc1ReadPart("c1", {}, { input: { filePath: rawPath } }) },
    ],
    partsV2: [{
      session_id: "ses_a", call_id: "c1", time_updated: 6,
      data: oc2ReadPart("c1", {}, { input: { path: "other.md" } }),
    }],
  });
  const config = ocConfig(join(dir, "none.db"), {
    homes: [{ home, project: "container" }],
    project: { detectRoot: false },
  });
  const reads = readsOf(await collect(extractOpenCode({ store: ocStore(dir), config })));
  assert.deepEqual(reads.map((read) => [read.call_id, read.path]), [["c1", "a.md"]]);
});
