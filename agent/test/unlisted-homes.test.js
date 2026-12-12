// unlisted-homes.test.js: doctor's "unlisted homes" check (feature 0019): the
// directories beside the listed homes that hold events a sync would record.
// Every fixture lives in a temporary directory, and every harness's own input is
// configured there, so no test touches a real home. The context has no store: a
// check that touched one would throw.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync, linkSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { CHECKS } from "../src/doctor.js";
import {
  agyGeneration, antigravityRoot, codexRollout, codexSessionMeta, codexTurnContext, codexUsageRecord, junieSession,
  JUNIE_TIME, ocData1, openCodeDb, responseLine,
} from "./helpers.js";

const run = (ctx) => CHECKS.find((check) => check.name === "unlisted homes").run(ctx);

// A path as doctor words it, relative to `~`. Under an empty HOME that shortening prefixes every absolute path.
function shown(path) {
  const home = homedir();
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
}

// A sandbox directory with one listed home, `sb/listed`, and the device's own inputs under `own`.
function fixture(context) {
  // realpath: tmpdir() may itself be a symlink (macOS), and paths are compared.
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "harness-unlisted-")));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const beside = join(dir, "sb");
  const listed = makeDirectory(beside, "listed");
  const sources = {
    "claude-code": { root: join(dir, "own", "cc") },
    opencode: { db: join(dir, "own", "opencode.db") },
    junie: { root: join(dir, "own", "junie") },
    codex: { root: join(dir, "own", "codex") },
    antigravity: { root: join(dir, "own", "antigravity") },
  };
  const ctx = (homes = [{ home: listed }], over = {}) => ({
    config: { sources, homes, _path: join(dir, "config.json") },
    ccEnabled: true, ocEnabled: true, jnEnabled: true, cxEnabled: true, agEnabled: true,
    ...over,
  });
  return { dir, beside, listed, sources, ctx, home: (name) => makeDirectory(beside, name) };
}

function makeDirectory(...parts) {
  const path = join(...parts);
  mkdirSync(path, { recursive: true });
  return path;
}

const record = (requestId, over = {}) => ({
  type: "assistant", requestId, sessionId: "s1", timestamp: "2026-09-01T10:00:00Z", cwd: "/work",
  message: { model: "claude-sonnet-5", usage: { input_tokens: 1, output_tokens: 2 } },
  ...over,
});

function writeTranscript(path, ...records) {
  writeFileSync(path, records.map((line) => JSON.stringify(line) + "\n").join(""));
  return path;
}

// A Claude Code transcript of one event per request id, in a home.
function transcript(home, ...requestIds) {
  const project = makeDirectory(home, ".claude", "projects", "proj");
  const records = (requestIds.length ? requestIds : ["r1"]).map((id) => record(id));
  return writeTranscript(join(project, "s1.jsonl"), ...records);
}

const openCodePath = (home) => join(makeDirectory(home, ".local", "share", "opencode"), "opencode.db");

function openCodeHome(home) {
  openCodeDb(openCodePath(home), {
    sessions: [{ id: "s1", directory: "/work" }],
    messages: [{ id: "m1", session_id: "s1", time_created: 1, time_updated: 1, data: ocData1() }],
  });
}

function junieHome(home) {
  junieSession(join(home, ".junie", "sessions"), {
    id: "session-1",
    events: [responseLine()],
    summary: { createdAt: JUNIE_TIME, projectDir: "/work" },
  });
}

function codexHome(home) {
  const lines = [codexSessionMeta(), codexTurnContext(), codexUsageRecord()];
  codexRollout(join(home, ".codex", "sessions"), { lines });
}

function antigravityHome(home) {
  antigravityRoot(join(home, ".gemini", "antigravity-cli"), {
    conversations: [{ id: "c1", steps: [{ idx: 0, seconds: 1796000000 }], generations: [agyGeneration()] }],
  });
}

test("an unlisted home is named with its events of each harness, and what to do", async (context) => {
  const sandbox = fixture(context);
  const home = sandbox.home("new");
  transcript(home);
  openCodeHome(home);
  junieHome(home);
  codexHome(home);
  antigravityHome(home);
  const result = await run(sandbox.ctx());
  assert.equal(result.ok, false);
  assert.equal(
    result.detail,
    `1 unlisted home beside the listed ones: ${shown(home)} (1 claude-code event, 1 opencode event, 1 junie event, ` +
      `1 codex event, 1 antigravity event). Add each to "homes" in ${join(sandbox.dir, "config.json")} with its ` +
      `"project": a stored event keeps the project it was first filed under`,
  );
});

test("the remainder of an OpenCode 2 session alone names its home", async (context) => {
  const sandbox = fixture(context);
  const home = sandbox.home("new");
  openCodeDb(openCodePath(home), { v1: false, v2: true, sessionsV2: [{ id: "s1", tokens_input: 10 }] });
  const result = await run(sandbox.ctx());
  assert.equal(result.ok, false);
  assert.match(result.detail, /new \(1 opencode event\)/);
});

test("every unlisted home is named, in path order", async (context) => {
  const sandbox = fixture(context);
  transcript(sandbox.home("b"), "r1", "r2");
  transcript(sandbox.home("a"));
  const result = await run(sandbox.ctx());
  assert.equal(result.ok, false);
  assert.match(result.detail, /^2 unlisted homes beside the listed ones: /);
  const [first, second] = ["a", "b"].map((name) => shown(join(sandbox.beside, name)));
  assert.ok(result.detail.includes(`${first} (1 claude-code event); ${second} (2 claude-code events)`));
});

test("a directory without events does not fail the check and is not named", async (context) => {
  const sandbox = fixture(context);
  const home = sandbox.home("new");
  openCodeDb(openCodePath(home), {});
  const project = makeDirectory(home, ".claude", "projects", "proj");
  writeTranscript(join(project, "s1.jsonl"), record("r1", { timestamp: "not a time" })); // the sync would drop it
  const result = await run(sandbox.ctx());
  const detail = `no unlisted home beside the listed ones, looked in ${shown(sandbox.beside)}`;
  assert.deepEqual(result, { ok: true, detail });
});

test("a disabled source's events do not count", async (context) => {
  const sandbox = fixture(context);
  codexHome(sandbox.home("new"));
  assert.equal((await run(sandbox.ctx(undefined, { cxEnabled: false }))).ok, true);
});

test("beside an entry ending in * nothing is unlisted", async (context) => {
  const sandbox = fixture(context);
  transcript(sandbox.home("new"));
  assert.equal((await run(sandbox.ctx([{ home: join(sandbox.beside, "*") }]))).ok, true);
});

test("the device's own home beside a listed one is not named", async (context) => {
  const sandbox = fixture(context);
  const home = sandbox.home("own-home");
  transcript(home);
  sandbox.sources["claude-code"].root = join(home, ".claude", "projects");
  assert.equal((await run(sandbox.ctx())).ok, true);
});

test("a file a sync already reads through a listed home does not count", async (context) => {
  const sandbox = fixture(context);
  const read = transcript(sandbox.listed);
  const linked = join(makeDirectory(sandbox.home("new"), ".claude", "projects", "proj"), "s1.jsonl");
  linkSync(read, linked);
  assert.equal((await run(sandbox.ctx())).ok, true);
});

test("an unlisted home does not hide another that holds the same file", async (context) => {
  const sandbox = fixture(context);
  const first = transcript(sandbox.home("a"));
  const second = join(makeDirectory(sandbox.home("b"), ".claude", "projects", "proj"), "s1.jsonl");
  linkSync(first, second);
  const result = await run(sandbox.ctx());
  assert.match(result.detail, /a \(1 claude-code event\); .*b \(1 claude-code event\)/);
});

// A sync gives a Junie log to the first input that holds it, in path order, and reads nothing without a creation time.
function sharedJunieLog(sandbox, unlistedName) {
  const session = { id: "session-1", events: [responseLine()] }; // no summary.json, so no creation time
  const unread = junieSession(join(sandbox.listed, ".junie", "sessions"), session);
  const home = sandbox.home(unlistedName);
  junieHome(home);
  const log = join(home, ".junie", "sessions", "session-1", "events.jsonl");
  rmSync(log);
  linkSync(unread, log);
}

test("a log a listed home holds and no sync reads counts where listing would read it", async (context) => {
  const sandbox = fixture(context);
  sharedJunieLog(sandbox, "a");
  assert.match((await run(sandbox.ctx())).detail, /a \(1 junie event\)/);
});

test("a log that stays with an earlier listed home, which cannot read it, does not count", async (context) => {
  const sandbox = fixture(context);
  sharedJunieLog(sandbox, "new");
  assert.equal((await run(sandbox.ctx())).ok, true);
});

test("a log that the first listed home holding it cannot read is not read through a later one", async (context) => {
  const sandbox = fixture(context);
  sharedJunieLog(sandbox, "a"); // `listed` holds the log and cannot read it
  const later = sandbox.home("z-listed");
  junieHome(later);
  const log = join(later, ".junie", "sessions", "session-1", "events.jsonl");
  rmSync(log);
  linkSync(join(sandbox.listed, ".junie", "sessions", "session-1", "events.jsonl"), log);
  const result = await run(sandbox.ctx([{ home: sandbox.listed }, { home: later }]));
  assert.match(result.detail, /a \(1 junie event\)/);
});

test("a symlink to a directory is not looked at", async (context) => {
  const sandbox = fixture(context);
  const elsewhere = makeDirectory(sandbox.dir, "elsewhere");
  transcript(elsewhere);
  symlinkSync(elsewhere, join(sandbox.beside, "link"));
  assert.equal((await run(sandbox.ctx())).ok, true);
});

test("a file that leads outside its directory is not read", async (context) => {
  const sandbox = fixture(context);
  const outside = writeTranscript(join(sandbox.dir, "outside.jsonl"), record("x1"), record("x2"));
  const home = sandbox.home("new");
  const project = makeDirectory(home, ".claude", "projects", "proj");
  symlinkSync(outside, join(project, "linked.jsonl"));
  assert.equal((await run(sandbox.ctx())).ok, true);
  writeTranscript(join(project, "own.jsonl"), record("r1"));
  assert.match((await run(sandbox.ctx())).detail, /new \(1 claude-code event\)/);
});

test("an unreadable file does not hide a readable one", { skip: process.getuid?.() === 0 }, async (context) => {
  const sandbox = fixture(context);
  const home = sandbox.home("new");
  const unreadable = transcript(home);
  chmodSync(unreadable, 0o000);
  codexHome(home);
  assert.match((await run(sandbox.ctx())).detail, /new \(1 codex event\)/);
});

test("a database that cannot be read does not hide the other events", async (context) => {
  const sandbox = fixture(context);
  const home = sandbox.home("new");
  writeFileSync(openCodePath(home), "not a database");
  transcript(home);
  assert.match((await run(sandbox.ctx())).detail, /new \(1 claude-code event\)/);
});

test("the neighbors of a listed home that does not exist are looked at", async (context) => {
  const sandbox = fixture(context);
  transcript(sandbox.home("new"));
  const result = await run(sandbox.ctx([{ home: join(sandbox.beside, "gone") }]));
  assert.equal(result.ok, false);
  assert.match(result.detail, /new \(1 claude-code event\)/);
});

test("the check is absent without homes", async (context) => {
  const sandbox = fixture(context);
  assert.equal(await run(sandbox.ctx([])), null);
  const ctx = sandbox.ctx();
  delete ctx.config.homes;
  assert.equal(await run(ctx), null);
});

test("with entries that resolve to no home the check passes and says so", async (context) => {
  const sandbox = fixture(context);
  const result = await run(sandbox.ctx([{ home: join(sandbox.dir, "nothing", "*") }]));
  assert.deepEqual(result, { ok: true, detail: "no unlisted home: the entries resolve to no home to look beside" });
});
