// doctor.test.js — the pure pieces of doctor (§7).

import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, mkdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { redactDsn, overrideDrift, scanTranscripts, CHECKS, CHECK_NAMES } from "../src/doctor.js";
import { migration, throwawayPostgres } from "./postgres.js";
import { Pricing } from "../src/pricing.js";
import { LocalStore } from "../src/local-store.js";
import { projectRootOf } from "../src/project.js";
import { loadPricing } from "../src/pricing.js";
import { reconcileSessions } from "../src/sources/junie.js";
import { reconcileRollouts } from "../src/sources/codex.js";
import {
  table, event, openCodeDb, ocData1, ocData2, junieSession, junieUsage, responseLine, FIXTURE_MODELS,
  codexRollout, codexSessionMeta, codexThreadSettings, codexTokenCount, codexTurnContext, codexUsage, codexUsageRecord,
  codexNoUsage, agyGeneration, antigravityRoot, scratch, ccSession, ccTurn, traceLine, writeTrace, TRACE_PATH,
} from "./helpers.js";

// The registry's payoff: a single check runs against a hand-built context, with
// no config file, no network, no env fiddling.
const check = (name) => CHECKS.find((c) => c.name === name).run;

test("redactDsn masks a password containing @ and :, leaves the rest", () => {
  assert.equal(redactDsn("postgres://user:p@ss:w0rd@host:5432/db"), "postgres://user:***@host:5432/db");
});

test("redactDsn returns a password-less DSN and a non-URL unchanged", () => {
  assert.equal(redactDsn("postgres://user@host:5432/db"), "postgres://user@host:5432/db");
  assert.equal(redactDsn("not-a-dsn"), "not-a-dsn");
});

test("redactDsn masks a password query parameter, the first and a later one, and keeps the others", () => {
  assert.equal(redactDsn("postgres://user@host:5432/db?password=secret&sslmode=disable"),
    "postgres://user@host:5432/db?password=***&sslmode=disable");
  assert.equal(redactDsn("postgres:///db?host=/run/x&password=secret"), "postgres:///db?host=/run/x&password=***");
});

test("redactDsn masks a password query parameter with an @ in it, also beside a password before the @", () => {
  assert.equal(redactDsn("postgres://user@host/db?password=se@cret&sslmode=disable"),
    "postgres://user@host/db?password=***&sslmode=disable");
  assert.equal(redactDsn("postgres://user:first@host/db?password=se@cret"),
    "postgres://user:***@host/db?password=***");
});

test("redactDsn masks what the driver takes for the password, also in a form that does not look like one", () => {
  for (const [dsn, masked] of [
    ["postgres://u@host/db?%70assword=secret", "postgres://u@host/db?%70assword=***"],
    ["postgres://u@host/db?p%61ssword=secret&sslmode=disable",
      "postgres://u@host/db?p%61ssword=***&sslmode=disable"],
    ["postgres://u:secret&password=more@host/db", "postgres://u:***@host/db"],
    ["postgres://u@/db?host=/run/x&%70assword=secret", "postgres://u@/db?host=/run/x&%70assword=***"],
    ["postgres://u@host/db?password=se#cret", "postgres://u@host/db?password=***"],
  ]) {
    assert.equal(redactDsn(dsn), masked, dsn);
  }
});

test("redactDsn keeps the text that stands for an empty host while a DSN is read", () => {
  assert.equal(redactDsn("postgres://u:secret@host/db___NO_HOST___"), "postgres://u:***@host/db___NO_HOST___");
  assert.equal(redactDsn("postgres://___NO_HOST___:secret@/db"), "postgres://___NO_HOST___:***@/db");
});

test("the reasoning probe: reasoning tokens equal the output rate (guards Bug A)", () => {
  const r = new Pricing(table({ "anthropic/claude-sonnet-5": { input: 0, output: 25 } }), {}).price(
    event({ reasoning_tokens: 1_000_000 }),
  );
  assert.equal(r.cost_usd, 25);
});

test("overrideDrift reports a pin with no table entry as unverifiable, not a pass (C4)", () => {
  // The table lists terra-fast only under a different provider (Vercel), so the
  // openai-keyed pin cannot be checked — it must surface, not be skipped.
  const pricing = new Pricing(
    table({ "vercel/openai/gpt-5.6-terra-fast": { input: 4, output: 24 }, "p/x": { input: 2, output: 10 } }),
    { "openai/gpt-5.6-terra-fast": { input: 4, output: 24 }, "p/x": { input: 2, output: 10 } },
  );
  const r = overrideDrift(pricing);
  assert.deepEqual(r.unverifiable, ["openai/gpt-5.6-terra-fast"]);
  assert.equal(r.checked, 1);
  assert.equal(r.drift.length, 0);
});

test("overrideDrift flags a pin that has drifted from the table", () => {
  const pricing = new Pricing(table({ "p/x": { input: 2, output: 10 } }), { "p/x": { input: 9, output: 10 } });
  const r = overrideDrift(pricing);
  assert.equal(r.drift.length, 1);
  assert.match(r.drift[0], /p\/x input/);
});

// --- claude-code dedupe regression (bug 0004) -------------------------------

// Each record: a request id, its output tokens, and its input and cache
// counters, which are equal on every record of a request unless a test changes
// them. Every request but a streamed one is written twice, as Claude Code
// writes one record per content block.
function transcriptRoot(records) {
  const root = mkdtempSync(join(tmpdir(), "harness-usage-doctor-"));
  mkdirSync(join(root, "proj"));
  const line = ({ requestId, output, input = 2, cache5m = 100, cache1h = 0, cacheTotal = cache5m + cache1h }) =>
    JSON.stringify({
      type: "assistant", requestId, uuid: requestId, sessionId: "s", timestamp: "2026-11-01T10:00:00Z",
      message: {
        model: "claude-sonnet-5",
        usage: {
          input_tokens: input,
          output_tokens: output,
          cache_creation_input_tokens: cacheTotal,
          cache_creation: { ephemeral_5m_input_tokens: cache5m, ephemeral_1h_input_tokens: cache1h },
        },
      },
    });
  writeFileSync(join(root, "proj", "s.jsonl"), records.map(line).join("\n") + "\n");
  return root;
}

async function dedupeCheck(records) {
  const root = transcriptRoot(records);
  try {
    return await check("claude-code dedupe regression")({
      ccEnabled: true,
      ccRoot: root,
      ccScan: () => scanTranscripts(root),
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const repeated = (requestId, output) => [{ requestId, output }, { requestId, output }];

test("dedupe regression: a request streamed with partial output does not fail the check (bug 0004)", async () => {
  const result = await dedupeCheck([
    ...repeated("r1", 100),
    { requestId: "sub", output: 16 },
    { requestId: "sub", output: 324 },
  ]);
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /1 with partial output while streaming; 0 usage conflicts/);
});

test("dedupe regression: records of a request whose input differs fail the check", async () => {
  const result = await dedupeCheck([
    ...repeated("r1", 100),
    { requestId: "r2", output: 50 },
    { requestId: "r2", output: 50, input: 3 },
  ]);
  assert.equal(result.ok, false);
  assert.match(result.detail, /1 usage conflicts/);
});

test("dedupe regression: cache writes moved between the 5-minute and 1-hour counters fail the check", async () => {
  const result = await dedupeCheck([
    ...repeated("r1", 100),
    { requestId: "r2", output: 50, cache5m: 100, cache1h: 0 },
    { requestId: "r2", output: 50, cache5m: 0, cache1h: 100 },
  ]);
  assert.equal(result.ok, false);
  assert.match(result.detail, /1 usage conflicts/);
});

test("dedupe regression: with only streamed requests the ratio does not apply, and the check passes", async () => {
  const result = await dedupeCheck([
    { requestId: "sub", output: 16 },
    { requestId: "sub", output: 324 },
  ]);
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /1 with partial output while streaming; 0 usage conflicts/);
});

test("dedupe regression: transcripts without any request do not pass as all streamed", async () => {
  const root = mkdtempSync(join(tmpdir(), "harness-usage-doctor-"));
  mkdirSync(join(root, "proj"));
  writeFileSync(join(root, "proj", "s.jsonl"), JSON.stringify({ type: "user", uuid: "u1", sessionId: "s" }) + "\n");
  try {
    const result = await check("claude-code dedupe regression")({
      ccEnabled: true,
      ccRoot: root,
      ccScan: () => scanTranscripts(root),
    });
    assert.equal(result.ok, false);
    assert.doesNotMatch(result.detail, /every request streamed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("dedupe regression: with only streamed requests a conflict still fails the check", async () => {
  const result = await dedupeCheck([
    { requestId: "sub", output: 16 },
    { requestId: "sub", output: 324, input: 3 },
  ]);
  assert.equal(result.ok, false);
});

test("dedupe regression: a changed cache-creation total with the same TTL counters fails the check", async () => {
  const result = await dedupeCheck([
    ...repeated("r1", 100),
    { requestId: "r2", output: 50, cacheTotal: 100 },
    { requestId: "r2", output: 50, cacheTotal: 101 },
  ]);
  assert.equal(result.ok, false);
  assert.match(result.detail, /1 usage conflicts/);
});

// --- checks as a registry (plan 006 Move 3) --------------------------------

test("CHECK_NAMES lists the 30 checks in order", () => {
  assert.equal(CHECK_NAMES.length, 30);
  assert.equal(CHECK_NAMES[CHECK_NAMES.indexOf("reads recorded") + 1], "unit traces");
  assert.equal(CHECK_NAMES[CHECK_NAMES.indexOf("data dir") + 1], "installation");
  assert.equal(CHECK_NAMES[CHECK_NAMES.indexOf("opencode reconciliation") + 1], "junie sessions");
  assert.equal(CHECK_NAMES[CHECK_NAMES.indexOf("junie sessions") + 1], "codex sessions");
  assert.equal(CHECK_NAMES[CHECK_NAMES.indexOf("codex sessions") + 1], "antigravity conversations");
  assert.equal(CHECK_NAMES[CHECK_NAMES.indexOf("extra homes") + 1], "unlisted homes");
  assert.equal(CHECK_NAMES[0], "config file");
  assert.equal(CHECK_NAMES[1], "feature flags");
  assert.equal(CHECK_NAMES.at(-1), "projects are repo roots");
  assert.equal(CHECK_NAMES.at(-5), "postgres schema");
  assert.equal(CHECK_NAMES.at(-2), "last backup");
});

test("check 'device name' is trivially ok", () => {
  assert.deepEqual(check("device name")({ config: { device: "desktop" } }), { ok: true, detail: "desktop" });
});

test("check 'reasoning tokens billed' passes on a good table", () => {
  const pricing = new Pricing(table({ "anthropic/claude-opus-5": { input: 5, output: 25 } }), {}, { modelsPath: "/x" });
  const r = check("reasoning tokens billed")({ pricing });
  assert.equal(r.ok, true);
  assert.match(r.detail, /= \$25 \(must be \$25/);
});

test("check 'reasoning tokens billed' fails without throwing when the card is missing", () => {
  const pricing = new Pricing(table({}), {}, { modelsPath: "/x" });
  const r = check("reasoning tokens billed")({ pricing });
  assert.equal(r.ok, false);
  assert.match(r.detail, /no rate card for anthropic\/claude-opus-5/);
});

test("check 'scenarios resolve' is skipped with no scenarios, flags an unresolved one", () => {
  const pricing = new Pricing(table({ "openrouter/anthropic/claude-sonnet-5": { input: 2, output: 10 } }), {});
  assert.equal(check("scenarios resolve")({ config: { scenarios: [] }, pricing }), null);
  const bad = check("scenarios resolve")({ config: { scenarios: ["nope/model"] }, pricing });
  assert.equal(bad.ok, false);
  assert.match(bad.detail, /no rate card for: nope\/model/);
});

test("check 'override drift' reports an unverifiable pin via the registry", () => {
  const pricing = new Pricing(table({ "p/x": { input: 2, output: 10 } }), { "openai/gone": { input: 1, output: 1 } });
  const r = check("override drift")({ pricing });
  assert.match(r.detail, /1 unverifiable.*openai\/gone/);
});

test("check 'cost reproducible from stored rates' reads the shared store", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "harness-usage-"));
  const store = new LocalStore({ dataDir: dir });
  t.after(() => {
    try {
      store.close();
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  });
  // cost_usd = 1e6 * rate_input / 1e6 = 2, so recompute matches.
  store.record(event({ input_tokens: 1_000_000, cost_usd: 2, priced_by: "table", rate_input: 2, rate_output: 10, rate_cache_read: 0.2, rate_cache_write_5m: 2.5, rate_cache_write_1h: 5 }));
  const ok = check("cost reproducible from stored rates")({ store });
  assert.equal(ok.ok, true);
  assert.match(ok.detail, /1\/1 events carry rates; 0 mismatch/);

  store.record(event({ message_id: "m2", input_tokens: 1_000_000, cost_usd: 999, priced_by: "table", rate_input: 2, rate_output: 10, rate_cache_read: 0.2, rate_cache_write_5m: 2.5, rate_cache_write_1h: 5 }));
  const bad = check("cost reproducible from stored rates")({ store });
  assert.equal(bad.ok, false);
});

test("check 'no unpriced billable events' flags a non-local unpriced event", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "harness-usage-"));
  const store = new LocalStore({ dataDir: dir });
  t.after(() => {
    try {
      store.close();
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  });
  store.record(event({ provider: "mystery", model: "who", billing: "free", priced_by: "none", input_tokens: 10 }));
  const r = check("no unpriced billable events")({ store });
  assert.equal(r.ok, false);
  assert.match(r.detail, /mystery\/who \(1\)/);
});

// Plan 024: a request the API rejected (e.g. 400 "Unsupported service_tier: flex")
// is stored with zero tokens. It costs $0 under any rate, so it is not a gap.
test("check 'no unpriced billable events' ignores zero-token events", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "harness-usage-"));
  const store = new LocalStore({ dataDir: dir });
  t.after(() => {
    try {
      store.close();
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  });
  store.record(event({ provider: "openai", model: "gpt-5.6-terra-flex", billing: "free", priced_by: "none" }));
  const ok = check("no unpriced billable events")({ store });
  assert.equal(ok.ok, true);
  assert.match(ok.detail, /every non-local event carries a rate card/);

  store.record(
    event({
      message_id: "m2",
      provider: "openai",
      model: "gpt-5.6-terra-flex",
      billing: "free",
      priced_by: "none",
      cache_read_tokens: 1,
    }),
  );
  const bad = check("no unpriced billable events")({ store });
  assert.equal(bad.ok, false);
  assert.match(bad.detail, /1 events with no rate card: openai\/gpt-5.6-terra-flex \(1\)/);
});

// C1: the postgres schema check must run on its own, via ctx.postgres(), not a
// side channel populated by the connection check.
test("check 'postgres schema' reports on its own when the connection works", async () => {
  const ctx = { config: { postgres: { dsn: "postgres://x" } }, postgres: async () => ({ ok: true, gaps: { missingTables: [], missingColumns: [], missingAttribution: [] } }) };
  const r = await check("postgres schema")(ctx);
  assert.equal(r.ok, true);
  assert.match(r.detail, /usage_event, usage_scenario complete/);
});

test("check 'postgres schema' reports gaps", async () => {
  const ctx = { config: { postgres: { dsn: "postgres://x" } }, postgres: async () => ({ ok: true, gaps: { missingTables: ["usage_scenario"], missingColumns: [{ table: "usage_event", column: "priced_at" }], missingAttribution: ["trigger usage_event_lock"] } }) };
  const r = await check("postgres schema")(ctx);
  assert.equal(r.ok, false);
  assert.match(r.detail,
    /missing tables: usage_scenario; columns: usage_event\.priced_at; attribution: trigger usage_event_lock/);
});

test("check 'postgres schema' is omitted when unconfigured or the connection fails", async () => {
  assert.equal(await check("postgres schema")({ config: { postgres: { dsn: null } } }), null);
  const failing = { config: { postgres: { dsn: "postgres://x" } }, postgres: async () => { throw new Error("refused"); } };
  assert.equal(await check("postgres schema")(failing), null);
});

// --- liveness: last sync / last ship (plans/007) ---------------------------

// A ctx whose store returns one canned kv value, with a configurable threshold.
const kvCtx = (kv, { staleAfterMinutes = 60, dsn = "postgres://x" } = {}) => ({
  config: { sync: { staleAfterMinutes }, postgres: { dsn } },
  store: { getKV: (k) => (k in kv ? kv[k] : null) },
});
const epoch = (msAgo) => String(Math.floor((Date.now() - msAgo) / 1000));

test("check 'last sync': absent key fails with a prompt to run sync", () => {
  const r = check("last sync")(kvCtx({}));
  assert.equal(r.ok, false);
  assert.match(r.detail, /never recorded — run 'harness-usage sync'/);
});

test("check 'last sync': a fresh stamp passes", () => {
  const r = check("last sync")(kvCtx({ "sync:last_run": epoch(60_000) }));
  assert.equal(r.ok, true);
  assert.match(r.detail, /min ago \(\d{4}-\d\d-\d\dT.*Z\)/);
});

test("check 'last sync': a stale stamp fails with the threshold and the log hint", () => {
  const r = check("last sync")(kvCtx({ "sync:last_run": epoch(13 * 3600_000) }));
  assert.equal(r.ok, false);
  assert.match(r.detail, /h ago .* exceeds sync\.staleAfterMinutes=60/);
  assert.match(r.detail, /systemctl --user|launchctl print/);
});

test("check 'last sync': staleAfterMinutes is honoured", () => {
  const kv = { "sync:last_run": epoch(90 * 60_000) }; // 90 min old
  assert.equal(check("last sync")(kvCtx(kv, { staleAfterMinutes: 60 })).ok, false);
  assert.equal(check("last sync")(kvCtx(kv, { staleAfterMinutes: 120 })).ok, true);
});

test("check 'last ship': skipped (null) when no DSN is configured", () => {
  assert.equal(check("last ship")(kvCtx({}, { dsn: null })), null);
});

test("check 'last ship': reads its own key, fails when stale", () => {
  const fresh = check("last ship")(kvCtx({ "sync:last_ship_ok": epoch(0) }));
  assert.equal(fresh.ok, true);
  const stale = check("last ship")(kvCtx({ "sync:last_ship_ok": epoch(2 * 3600_000) }));
  assert.equal(stale.ok, false);
});

// --- last backup (plans/019) -----------------------------------------------

function backupCtx(t, { source = "server:backups/", staleAfterHours } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "harness-backup-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const ctx = { config: { backup: { source, dir, ...(staleAfterHours ? { staleAfterHours } : {}) } } };
  const dump = (name, hoursAgo) => {
    const p = join(dir, name);
    writeFileSync(p, "PGDMP");
    const when = new Date(Date.now() - hoursAgo * 3600_000);
    utimesSync(p, when, when);
  };
  return { ctx, dump };
}

test("check 'last backup': skipped (null) without backup.source", (t) => {
  assert.equal(check("last backup")(backupCtx(t, { source: null }).ctx), null);
  assert.equal(check("last backup")({ config: {} }), null);
});

test("check 'last backup': fails when no dump was pulled yet", (t) => {
  const r = check("last backup")(backupCtx(t).ctx);
  assert.equal(r.ok, false);
  assert.match(r.detail, /no dump in .* — run 'harness-usage pull-backup'/);
});

test("check 'last backup': judges the newest dump by its mtime", (t) => {
  const { ctx, dump } = backupCtx(t);
  dump("harness-telemetry-20261020T033000Z.dump", 70);
  const stale = check("last backup")(ctx);
  assert.equal(stale.ok, false);
  assert.match(stale.detail, /20261020T033000Z.*70\.0 h old .* exceeds backup\.staleAfterHours=48/);
  assert.match(stale.detail, /harness-db-pull/);

  dump("harness-telemetry-20261022T033000Z.dump", 5);
  const fresh = check("last backup")(ctx);
  assert.equal(fresh.ok, true);
  assert.match(fresh.detail, /20261022T033000Z\.dump, 5\.0 h old/);
});

test("check 'last backup': staleAfterHours is honoured", (t) => {
  const { ctx, dump } = backupCtx(t, { staleAfterHours: 72 });
  dump("harness-telemetry-20261020T033000Z.dump", 70);
  assert.equal(check("last backup")(ctx).ok, true);
});

// --- projects are repo roots (plans/008) -----------------------------------

test("check 'projects are repo roots': flags a subdirectory of a real repo", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "harness-usage-"));
  const store = new LocalStore({ dataDir: dir });
  t.after(() => { try { store.close(); } catch {} rmSync(dir, { recursive: true, force: true }); });

  // A real repo with a nested working dir, plus a non-repo path — only the
  // nested one should be flagged.
  const repo = mkdtempSync(join(tmpdir(), "repo-"));
  const nested = join(repo, "agent", "src");
  mkdirSync(nested, { recursive: true });
  mkdirSync(join(repo, ".git"), { recursive: true });
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  projectRootOf.cache.clear();

  store.record(event({ message_id: "a", project: nested }));
  store.record(event({ message_id: "b", project: nested }));
  store.record(event({ message_id: "c", project: "/gone/from/this/machine" }));

  const r = check("projects are repo roots")({ config: { project: { detectRoot: true } }, store });
  assert.equal(r.ok, false);
  assert.match(r.detail, /2 events under 1 subdirectory of a repo root/);
  assert.match(r.detail, /reroot-project\.mjs/);
});

test("check 'projects are repo roots': ok when all are roots, skipped when detectRoot off", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "harness-usage-"));
  const store = new LocalStore({ dataDir: dir });
  t.after(() => { try { store.close(); } catch {} rmSync(dir, { recursive: true, force: true }); });
  projectRootOf.cache.clear();
  store.record(event({ project: "/gone/entirely" })); // resolves to itself
  const ok = check("projects are repo roots")({ config: { project: { detectRoot: true } }, store });
  assert.equal(ok.ok, true);
  assert.match(ok.detail, /distinct projects, all repository roots/);
  assert.equal(check("projects are repo roots")({ config: { project: { detectRoot: false } }, store }), null);
});

// --- extra homes (plans/018) -----------------------------------------------

// A directory holding one home (`homes/norareit`) with a transcript and an
// OpenCode database, and an `outside` directory a symlink can point at.
function homeFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "harness-usage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = join(dir, "homes", "norareit");
  const slug = join(home, ".claude", "projects", "-work");
  const ocDir = join(home, ".local", "share", "opencode");
  mkdirSync(slug, { recursive: true });
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(join(dir, "outside"));
  const record = {
    type: "assistant", requestId: "r1", sessionId: "s1", timestamp: "2026-09-01T10:00:00Z", cwd: "/work",
    message: { model: "claude-sonnet-5", usage: { input_tokens: 1, output_tokens: 2 } },
  };
  writeFileSync(join(slug, "s1.jsonl"), JSON.stringify(record) + "\n");
  const data = JSON.stringify({
    role: "assistant", providerID: "openai", modelID: "gpt-6-sol", time: { completed: 1756720800000 },
    tokens: { input: 1, output: 2 },
  });
  const db = new DatabaseSync(join(ocDir, "opencode.db"));
  db.exec(`
    CREATE TABLE message (id TEXT, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
    CREATE TABLE session (id TEXT PRIMARY KEY, directory TEXT, parent_id TEXT, workspace_id TEXT);
    CREATE TABLE workspace (id TEXT PRIMARY KEY, branch TEXT, directory TEXT);
    INSERT INTO session (id, directory) VALUES ('s1', '/work');
    INSERT INTO message VALUES ('m1', 's1', 1, 1, '${data}'), ('m2', 's1', 2, 2, '${data}');
  `);
  db.close();
  const ctx = (homes) => ({ config: { homes }, ccEnabled: true, ocEnabled: true });
  return { dir, home, slug, ocDir, ctx };
}

test("check 'extra homes': absent without homes, lists a home and its project", async (t) => {
  const f = homeFixture(t);
  assert.equal(await check("extra homes")(f.ctx([])), null);

  const r = await check("extra homes")(f.ctx([{ home: join(f.dir, "homes", "*") }]));
  assert.equal(r.ok, true);
  assert.match(r.detail, /^1 home: .*norareit → norareit \(1 transcripts with 1 events, 2 opencode events\)$/);
});

test("check 'extra homes': a missing entry fails, a wildcard that matches nothing passes", async (t) => {
  const f = homeFixture(t);
  const missing = await check("extra homes")(f.ctx([{ home: join(f.dir, "nope") }]));
  assert.equal(missing.ok, false);
  assert.match(missing.detail, /not found: .*nope/);

  const none = await check("extra homes")(f.ctx([{ home: join(f.dir, "outside", "*") }]));
  assert.equal(none.ok, true);
  assert.equal(none.detail, "0 homes");
});

test("check 'extra homes': a database that cannot be read fails", async (t) => {
  const f = homeFixture(t);
  writeFileSync(join(f.ocDir, "opencode.db"), "not a database, but long enough to be read as one".repeat(4));
  const r = await check("extra homes")(f.ctx([{ home: f.home }]));
  assert.equal(r.ok, false);
  assert.match(r.detail, /cannot read .*opencode\.db/);
});

test("check 'extra homes': a database the extractor's query cannot read fails (review C2)", async (t) => {
  const f = homeFixture(t);
  // A real SQLite database with a `message` table, but not OpenCode's schema: a
  // bare count over `message` would pass it while extraction reads nothing.
  rmSync(join(f.ocDir, "opencode.db"));
  const db = new DatabaseSync(join(f.ocDir, "opencode.db"));
  db.exec("CREATE TABLE message (id TEXT); INSERT INTO message VALUES ('m1');");
  db.close();
  const r = await check("extra homes")(f.ctx([{ home: f.home }]));
  assert.equal(r.ok, false);
  assert.match(r.detail, /cannot read .*opencode\.db/);
});

test("check 'extra homes': a file that is not inside its home fails and is named", async (t) => {
  const f = homeFixture(t);
  const real = join(f.dir, "outside", "real.jsonl");
  writeFileSync(real, "{}\n");
  symlinkSync(real, join(f.slug, "s2.jsonl"));
  const r = await check("extra homes")(f.ctx([{ home: f.home }]));
  assert.equal(r.ok, false);
  assert.match(r.detail, /1 transcripts/);
  assert.match(r.detail, /skipped, not a file inside its home: .*s2\.jsonl/);
});

test("check 'extra homes': a transcript that cannot be read fails and is named (review C5)", async (t) => {
  if (process.getuid?.() === 0) return t.skip("root reads anything");
  const f = homeFixture(t);
  const locked = join(f.slug, "s1.jsonl");
  chmodSync(locked, 0o000);
  const r = await check("extra homes")(f.ctx([{ home: f.home }]));
  chmodSync(locked, 0o600);
  assert.equal(r.ok, false);
  assert.match(r.detail, /0 transcripts with 0 events/);
  assert.match(r.detail, /cannot read .*s1\.jsonl: .*EACCES/);
});

test("check 'extra homes': a database whose message is a view, not a table, fails", async (t) => {
  const f = homeFixture(t);
  const db = new DatabaseSync(join(f.ocDir, "opencode.db"));
  db.exec("ALTER TABLE message RENAME TO m2; CREATE VIEW message AS SELECT * FROM m2;");
  db.close();
  const r = await check("extra homes")(f.ctx([{ home: f.home }]));
  assert.equal(r.ok, false);
  assert.match(r.detail, /cannot read .*opencode\.db: not an OpenCode database/);
});

// --- OpenCode 2 (plan 025) -------------------------------------------------

function ocDoctorDb(t, spec) {
  const dir = mkdtempSync(join(tmpdir(), "harness-usage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return openCodeDb(join(dir, "opencode.db"), spec);
}
const ocCtx = (ocDb) => ({ ocEnabled: true, ocDb });
const ROLL = {
  tokens_input: 100, tokens_output: 10, tokens_reasoning: 5, tokens_cache_read: 1000, tokens_cache_write: 50,
};

test("check 'opencode db': a 1.19.6 database without kv passes and shows no conversion phase", (t) => {
  const path = ocDoctorDb(t, { sessions: [{ id: "s1" }], messages: [{ id: "m1", session_id: "s1", data: ocData1() }] });
  const r = check("opencode db")(ocCtx(path));
  assert.equal(r.ok, true);
  assert.equal(r.detail, `1 messages / 1 sessions (1.x) at ${path}`);
});

test("check 'opencode db': counts both parts of a converted database, with its phase", (t) => {
  const path = ocDoctorDb(t, {
    v2: true,
    sessions: [{ id: "s1" }],
    sessionsV2: [{ id: "s1" }, { id: "n1" }],
    messages: [{ id: "m1", session_id: "s1", data: ocData1() }],
    messagesV2: [
      { id: "m1", session_id: "s1", data: ocData2() },
      { id: "u1", session_id: "n1", type: "user", data: {} },
    ],
    kv: { "migration.v1-v2": { phase: "completed" } },
  });
  const r = check("opencode db")(ocCtx(path));
  assert.equal(r.ok, true);
  assert.equal(
    r.detail,
    `1 messages / 1 sessions (1.x), 2 messages / 2 sessions (2.x, conversion completed) at ${path}`,
  );
});

test("check 'opencode db': a 2.x-only database passes; one with neither part fails", (t) => {
  const v2 = ocDoctorDb(t, { v1: false, v2: true, sessionsV2: [{ id: "n1" }] });
  const ok = check("opencode db")(ocCtx(v2));
  assert.equal(ok.ok, true);
  assert.equal(ok.detail, `0 messages / 1 sessions (2.x) at ${v2}`);

  const dir = mkdtempSync(join(tmpdir(), "harness-usage-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const other = join(dir, "other.db");
  const db = new DatabaseSync(other);
  db.exec("CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT)");
  db.close();
  const bad = check("opencode db")(ocCtx(other));
  assert.equal(bad.ok, false);
  assert.match(bad.detail, /not an OpenCode database/);
});

test("check 'opencode reconciliation': 1.x on session, every 2.x session on 1.x plus 2.x-only messages", (t) => {
  const spec = (n2Input) => ({
    v2: true,
    sessions: [{ id: "s1", ...ROLL }],
    sessionsV2: [{ id: "s1", ...ROLL }, { id: "n1", ...ROLL, tokens_input: n2Input }],
    messages: [{ id: "m1", session_id: "s1", data: ocData1() }],
    // The converted session's 2.x copy has lost its tokens (a compaction row): its 1.x messages count instead.
    messagesV2: [
      { id: "m1", session_id: "s1", type: "compaction", data: { status: "completed" } },
      { id: "a1", session_id: "n1", data: ocData2() },
    ],
  });
  const good = check("opencode reconciliation")(ocCtx(ocDoctorDb(t, spec(100))));
  assert.equal(good.ok, true);
  assert.equal(
    good.detail,
    "1.x: 1/1 sessions reconcile per-message sums vs rollup columns; " +
      "2.x: 2/2 sessions reconcile (1.x messages plus 2.x-only messages plus the remainder vs session_v2 rollups); " +
      "0 with a remainder of 0 tokens (input 0, output 0, reasoning 0, cache read 0, cache write 0)",
  );
  // A rollup above its messages is a remainder, and the check passes.
  const titled = check("opencode reconciliation")(ocCtx(ocDoctorDb(t, spec(101))));
  assert.equal(titled.ok, true);
  assert.match(titled.detail, /2\/2 sessions reconcile .*; 1 with a remainder of 1 tokens \(input 1, output 0,/);
  // Only a rollup below its messages fails.
  const bad = check("opencode reconciliation")(ocCtx(ocDoctorDb(t, spec(99))));
  assert.equal(bad.ok, false);
  assert.match(bad.detail, /2\.x: 1\/2 sessions reconcile .* — first mismatch: .*"n1"/);
});

test("check 'extra homes': a home with a 2.x-only database is read", async (t) => {
  const f = homeFixture(t);
  rmSync(join(f.ocDir, "opencode.db"));
  openCodeDb(join(f.ocDir, "opencode.db"), {
    v1: false,
    v2: true,
    sessionsV2: [{ id: "n1", directory: "/work" }],
    messagesV2: [{ id: "a1", session_id: "n1", data: ocData2() }],
  });
  const r = await check("extra homes")(f.ctx([{ home: f.home }]));
  assert.equal(r.ok, true);
  assert.match(r.detail, /1 opencode events/);
});

test("check 'price table freshness': dated from the source that won, catalogue or models.json", () => {
  const meta = (days, modelsPath) => ({ pricing: { meta: { updatedAt: Date.now() - days * 86_400_000, modelsPath } } });
  const fresh = check("price table freshness")(meta(2, "/db#kv:models-dev:v3:catalog"));
  assert.equal(fresh.ok, true);
  assert.match(fresh.detail, /^\/db#kv:models-dev:v3:catalog last updated 2\.0 days ago$/);
  const stale = check("price table freshness")(meta(20, "/m/models.json"));
  assert.equal(stale.ok, false);
  assert.match(stale.detail, /20\.0 days ago — run OpenCode to refresh it/);
  const none = check("price table freshness")({ pricing: { meta: { updatedAt: null, modelsPath: "/m/models.json" } } });
  assert.equal(none.ok, false);
  assert.match(none.detail, /no price table loaded/);
});

test("check 'price table' (R1): names a catalogue that was ignored, and still passes on models.json", () => {
  const pricing = (meta) => new Pricing(table({ "openai/gpt-6.2-sol": { input: 2, output: 10 } }), {}, meta);
  const plain = check("price table")({ pricing: pricing({ modelsPath: "/m/models.json", tableError: null }) });
  assert.deepEqual(plain, { ok: true, detail: "1 models from /m/models.json" });
  const ignored = check("price table")({
    pricing: pricing({ modelsPath: "/m/models.json", tableError: null, ignored: ["/db: no usable rate card"] }),
  });
  assert.equal(ignored.ok, true);
  assert.equal(ignored.detail, "1 models from /m/models.json; ignored: /db: no usable rate card");
});

test("check 'price table' (R4): fails when no source is usable, and names what was ignored", () => {
  const pricing = new Pricing({}, {}, {
    modelsPath: "/m/models.json",
    tableError: new Error("no usable rate card"),
    ignored: ["/m/models.json: no usable rate card"],
  });
  const r = check("price table")({ pricing });
  assert.equal(r.ok, false);
  assert.equal(
    r.detail,
    "failed to load /m/models.json: no usable rate card; ignored: /m/models.json: no usable rate card",
  );
});

// --- junie (feature 0001) --------------------------------------------------

const JUNIE_ID = "session-261203-170829-abcd";
const SUBAGENT = { kind: "CustomAgent", name: "reviewer" };

// A summary whose totals are the sum of junieRoot's two responses by default.
function junieSummary({ main = junieUsage(), sub = junieUsage() } = {}) {
  return {
    createdAt: Date.parse("2026-12-03T16:08:29Z"),
    projectDir: "/work",
    mainAgent: { modelUsage: [main] },
    subagents: [{ name: "reviewer", modelUsage: [sub] }],
  };
}

function junieDirectory(context) {
  const root = mkdtempSync(join(tmpdir(), "harness-usage-doctor-junie-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function junieRoot(context, session = {}) {
  const root = junieDirectory(context);
  junieSession(root, {
    id: JUNIE_ID,
    events: [responseLine(), responseLine({ agent: SUBAGENT })],
    summary: junieSummary(),
    ...session,
  });
  return root;
}

const junieContext = (root) => ({
  config: {}, jnEnabled: true, jnRoot: root, jnScan: () => reconcileSessions(root),
});
const junieCheck = (root) => check("junie sessions")(junieContext(root));

test("check 'junie sessions': absent when disabled, fails without the directory", async (context) => {
  assert.equal(await check("junie sessions")({ jnEnabled: false }), null);
  const result = await junieCheck(join(junieDirectory(context), "missing"));
  assert.equal(result.ok, false);
  assert.match(result.detail, /^path not found: /);
});

test("check 'junie sessions': passes when each agent reconciles with the summary", async (context) => {
  const result = await junieCheck(junieRoot(context));
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /1 sessions, 2 response events/);
});

test("check 'junie sessions': a differing counter of either agent fails and names the session", async (context) => {
  for (const [who, summary] of [
    ["main", junieSummary({ main: junieUsage({ outputTokens: 11 }) })],
    ["reviewer", junieSummary({ sub: junieUsage({ cacheCreateTokens: 0 }) })],
  ]) {
    const result = await junieCheck(junieRoot(context, { summary }));
    assert.equal(result.ok, false, who);
    assert.match(result.detail, new RegExp(`${JUNIE_ID}.*${who}`));
  }
});

test("check 'junie sessions': no summary and no createdAt are counted, not failed", async (context) => {
  const root = junieRoot(context, { summary: undefined, index: { createdAt: 1, projectDir: "/work" } });
  junieSession(root, { id: "session-261203-180000-none", events: [responseLine()] });
  const result = await junieCheck(root);
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /1 with usage and no summary\.json/);
  assert.match(result.detail, /1 with usage and no creation time/);
});

test("check 'junie sessions': a summary with usage and no response event fails", async (context) => {
  const result = await junieCheck(junieRoot(context, { events: [{ kind: "TaskStartedEvent" }] }));
  assert.equal(result.ok, false);
  assert.match(result.detail, new RegExp(JUNIE_ID));
});

function junieHome(context) {
  const home = junieDirectory(context);
  const root = join(home, ".junie", "sessions");
  const eventsPath = junieSession(root, {
    id: JUNIE_ID, events: [responseLine(), responseLine()], summary: junieSummary(),
  });
  const run = () => check("extra homes")({ config: { homes: [{ home }] }, jnEnabled: true });
  return { eventsPath, run };
}

test("check 'extra homes': counts a home's Junie events", async (context) => {
  const result = await junieHome(context).run();
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /\(2 junie events\)$/);
});

test("check 'extra homes': a Junie file outside its home fails and is named", async (context) => {
  const fixture = junieHome(context);
  const outside = join(junieDirectory(context), "events.jsonl");
  writeFileSync(outside, "");
  rmSync(fixture.eventsPath);
  symlinkSync(outside, fixture.eventsPath);
  const result = await fixture.run();
  assert.equal(result.ok, false);
  assert.ok(result.detail.includes(`not a file inside its home: ${fixture.eventsPath}`), result.detail);
});

test("check 'extra homes': the Junie path checked is the path read", async (context) => {
  const home = junieDirectory(context);
  const root = join(home, ".junie", "sessions");
  mkdirSync(root, { recursive: true });
  junieSession(join(home, "kept"), { id: JUNIE_ID, summary: junieSummary() });
  const link = join(root, JUNIE_ID);
  symlinkSync(join(junieRoot(context), JUNIE_ID), link);
  // The link turns back into the home once the listing has resolved what to read.
  const { realpath } = fsPromises;
  context.mock.method(fsPromises, "realpath", async (path) => {
    const real = await realpath(path);
    if (path === join(link, "events.jsonl")) {
      rmSync(link);
      symlinkSync(join(home, "kept", JUNIE_ID), link);
    }
    return real;
  });
  syncBuiltinESMExports();
  context.after(() => {
    context.mock.restoreAll();
    syncBuiltinESMExports();
  });

  const result = await check("extra homes")({ config: { homes: [{ home }] }, jnEnabled: true });
  assert.equal(result.ok, false, result.detail);
  assert.ok(result.detail.includes(`not a file inside its home: ${join(link, "events.jsonl")}`), result.detail);
});

test("check 'extra homes': an unreadable Junie file fails", { skip: process.getuid?.() === 0 }, async (context) => {
  const fixture = junieHome(context);
  chmodSync(fixture.eventsPath, 0o000);
  const result = await fixture.run();
  chmodSync(fixture.eventsPath, 0o600);
  assert.equal(result.ok, false);
  assert.ok(result.detail.includes(`cannot read ${fixture.eventsPath}`), result.detail);
});

test("check 'models priced': reads Junie's models with the provider of their names", async (context) => {
  const pricing = await loadPricing({ modelsJsonPath: FIXTURE_MODELS });
  const run = (models) => {
    const events = models.map((model) => responseLine({ modelUsage: [junieUsage({ model })] }));
    const root = junieRoot(context, { events });
    return check("models priced")({ pricing, ...junieContext(root) });
  };
  const dated = await run(["gpt-4.1-2025-04-14", "gpt-4.1-mini-2025-04-14"]);
  assert.equal(dated.ok, true, dated.detail);
  assert.match(dated.detail, /all 2 /);
  const unknown = await run(["glm-5", "gemini-unknown"]);
  assert.equal(unknown.ok, false);
  assert.match(unknown.detail, /google\/gemini-unknown, null\/glm-5/);
});

test("check 'junie sessions': a session left unread is counted and not failed", async (context) => {
  const summary = junieSummary({ main: junieUsage({ outputTokens: 11 }) });
  delete summary.createdAt;
  const result = await junieCheck(junieRoot(context, { summary }));
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /2 response events/);
  assert.match(result.detail, /1 with usage and no creation time/);
});

test("check 'junie sessions': response lines without a time fail against the summary", async (context) => {
  const events = [responseLine({ timestampMs: null }), responseLine({ agent: SUBAGENT, timestampMs: null })];
  const result = await junieCheck(junieRoot(context, { events }));
  assert.equal(result.ok, false);
  assert.match(result.detail, new RegExp(JUNIE_ID));
});

test("check 'junie sessions': a summary with usage and no events.jsonl fails", async (context) => {
  const root = junieRoot(context);
  rmSync(join(root, JUNIE_ID, "events.jsonl"));
  const result = await junieCheck(root);
  assert.equal(result.ok, false);
  assert.match(result.detail, new RegExp(JUNIE_ID));
});

test("check 'junie sessions': names a session by its directory, not by the link to it", async (context) => {
  for (const withLog of [true, false]) {
    const kept = junieRoot(context, { summary: junieSummary({ main: junieUsage({ outputTokens: 11 }) }) });
    if (!withLog) rmSync(join(kept, JUNIE_ID, "events.jsonl"));
    const root = junieDirectory(context);
    symlinkSync(join(kept, JUNIE_ID), join(root, "session-261203-170829-zzzz"));
    const result = await junieCheck(root);
    assert.equal(result.ok, false);
    assert.match(result.detail, new RegExp(JUNIE_ID), `events.jsonl: ${withLog}`);
  }
});

test("check 'models priced': reads the Junie models of the extra homes", async (context) => {
  const pricing = await loadPricing({ modelsJsonPath: FIXTURE_MODELS });
  const home = junieDirectory(context);
  junieSession(join(home, ".junie", "sessions"), {
    id: JUNIE_ID,
    events: [responseLine({ modelUsage: [junieUsage({ model: "glm-5" })] })],
    summary: junieSummary(),
  });
  const result = await check("models priced")({
    pricing,
    ...junieContext(join(home, "no-sessions-of-the-device")),
    config: { homes: [{ home }] },
  });
  assert.equal(result.ok, false);
  assert.match(result.detail, /null\/glm-5/);
});

test("check 'junie sessions': a response line without a time fails when the totals agree too", async (context) => {
  const none = { inputTokens: 0, cacheInputTokens: 0, cacheCreateTokens: 0, outputTokens: 0 };
  const events = [responseLine({ modelUsage: [junieUsage(none)], timestampMs: null })];
  const summary = { ...junieSummary({ main: junieUsage(none) }), subagents: [] };
  const result = await junieCheck(junieRoot(context, { events, summary }));
  assert.equal(result.ok, false, result.detail);
  assert.match(result.detail, new RegExp(`${JUNIE_ID}: 1 response lines without a time`));
});

test("check 'junie sessions': an untimed response without a creation time is left unread", async (context) => {
  const summary = junieSummary();
  delete summary.createdAt;
  const result = await junieCheck(junieRoot(context, { events: [responseLine({ timestampMs: null })], summary }));
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /1 with usage and no creation time/);
});

test("the dedupe scan ends a line where the extractor does", async (context) => {
  const root = junieDirectory(context);
  mkdirSync(join(root, "proj"));
  const record = {
    type: "assistant", requestId: "r1", cwd: "/p\u2028q",
    message: { model: "claude-sonnet-5", usage: { input_tokens: 1, output_tokens: 2 } },
  };
  writeFileSync(join(root, "proj", "s.jsonl"), `${JSON.stringify(record)}\n`);
  const { totals } = await scanTranscripts(root);
  assert.equal(totals.uniqueRequests, 1);
});

test("'extra homes' and 'models priced' share one read of a home's Junie sessions", async (context) => {
  const pricing = await loadPricing({ modelsJsonPath: FIXTURE_MODELS });
  const home = junieDirectory(context);
  const eventsPath = junieSession(join(home, ".junie", "sessions"), {
    id: JUNIE_ID,
    events: [responseLine({ modelUsage: [junieUsage({ model: "glm-5" })] })],
    summary: junieSummary(),
  });
  const shared = { pricing, ...junieContext(join(home, "none")), config: { homes: [{ home }] } };
  assert.match((await check("extra homes")(shared)).detail, /1 junie events/);
  rmSync(eventsPath);
  assert.match((await check("models priced")(shared)).detail, /null\/glm-5/);
});

// --- codex (feature 0002) --------------------------------------------------

function codexDirectory(context) {
  const root = mkdtempSync(join(tmpdir(), "harness-usage-doctor-codex-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

// Two responses whose thread totals add up as Codex writes them.
function codexLines({ threadTotal = {}, secondId = "resp_2" } = {}) {
  const total = Object.fromEntries(Object.entries(codexUsage()).map(([counter, count]) => [counter, 2 * count]));
  return [
    codexSessionMeta(),
    codexTurnContext(),
    codexUsageRecord(),
    codexTokenCount(),
    codexUsageRecord({ response_id: secondId, thread_token_usage: { ...total, ...threadTotal } }),
  ];
}

const codexContext = (root) => ({
  cxEnabled: true, cxRoot: root, cxScan: () => reconcileRollouts(root), config: { homes: [] },
});
const codexCheck = (root) => check("codex sessions")(codexContext(root));

test("check 'codex sessions': absent when disabled, fails without the directory", async (context) => {
  assert.equal(await check("codex sessions")({ cxEnabled: false }), null);
  const result = await codexCheck(join(codexDirectory(context), "missing"));
  assert.equal(result.ok, false);
  assert.match(result.detail, /path not found/);
});

test("check 'codex sessions': passes when each file's thread totals are its records' sum", async (context) => {
  const root = codexDirectory(context);
  codexRollout(root, { lines: codexLines() });
  codexRollout(root, { name: "rollout-b.jsonl", lines: codexLines() });
  const result = await codexCheck(root);
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /^2 rollout files, 4 records/);
});

test("check 'codex sessions': records without an id or the shape are counted apart, not failed", async (context) => {
  const root = codexDirectory(context);
  codexRollout(root, { lines: codexLines({ secondId: null }) });
  const total = { thread_token_usage: codexUsage() };
  codexRollout(root, { name: "rollout-b.jsonl", lines: [codexUsageRecord({ ...total, session_id: undefined })] });
  const result = await codexCheck(root);
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /3 records/);
  assert.match(result.detail, /1 without a response_id/);
  assert.match(result.detail, /1 without the shape to be keyed/);
});

test("check 'codex sessions': a differing counter fails and names the file", async (context) => {
  for (const counter of Object.keys(codexUsage())) {
    const root = codexDirectory(context);
    const path = codexRollout(root, { lines: codexLines({ threadTotal: { [counter]: 1 } }) });
    const result = await codexCheck(root);
    assert.equal(result.ok, false, counter);
    assert.ok(result.detail.includes(`${path}: ${counter}`), result.detail);
  }
});

test("check 'codex sessions': a last record without thread totals fails", async (context) => {
  const root = codexDirectory(context);
  const path = codexRollout(root, { lines: [codexUsageRecord({ thread_token_usage: undefined })] });
  const result = await codexCheck(root);
  assert.equal(result.ok, false);
  assert.ok(result.detail.includes(path), result.detail);
});

test("check 'codex sessions': token_count lines without a record fail, a file with neither passes", async (context) => {
  const root = codexDirectory(context);
  codexRollout(root, { name: "rollout-empty.jsonl", lines: [codexSessionMeta(), codexTurnContext()] });
  assert.equal((await codexCheck(root)).ok, true);
  const path = codexRollout(root, { lines: [codexSessionMeta(), codexTokenCount()] });
  const result = await codexCheck(root);
  assert.equal(result.ok, false);
  assert.ok(result.detail.includes(`${path}: token_count lines and no token_usage_record`), result.detail);
});

function codexHome(context) {
  const home = codexDirectory(context);
  const path = codexRollout(join(home, ".codex", "sessions"), { lines: codexLines() });
  const run = () => check("extra homes")({ config: { homes: [{ home }] }, cxEnabled: true });
  return { home, path, run };
}

test("check 'extra homes': counts a home's Codex events", async (context) => {
  const result = await codexHome(context).run();
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /\(2 codex events\)$/);
});

test("check 'extra homes': a Codex rollout outside its home fails and is named", async (context) => {
  const fixture = codexHome(context);
  const outside = codexRollout(codexDirectory(context), { lines: codexLines() });
  rmSync(fixture.path);
  symlinkSync(outside, fixture.path);
  const result = await fixture.run();
  assert.equal(result.ok, false);
  assert.ok(result.detail.includes(`not a file inside its home: ${fixture.path}`), result.detail);
});

const unlessRoot = { skip: process.getuid?.() === 0 };

test("check 'extra homes': an unreadable Codex rollout fails and is named", unlessRoot, async (context) => {
  const fixture = codexHome(context);
  chmodSync(fixture.path, 0o000); // the directory stays writable, so the cleanup can remove the file
  const result = await fixture.run();
  assert.equal(result.ok, false);
  assert.ok(result.detail.includes(`cannot read ${fixture.path}`), result.detail);
});

test("check 'models priced': includes the Codex pairs of the device and of the homes", async (context) => {
  const pricing = new Pricing(table({ "openai/gpt-6.1-sol": { input: 1, output: 1 } }), {});
  const lines = (model) => [codexSessionMeta(), codexThreadSettings("priority"), codexTurnContext(model),
    codexUsageRecord()];
  const root = codexDirectory(context);
  codexRollout(root, { lines: lines("gpt-6.1-sol") });
  const home = codexDirectory(context);
  codexRollout(join(home, ".codex", "sessions"), { lines: lines("gpt-6.2-sol") });
  const result = await check("models priced")({ pricing, ...codexContext(root), config: { homes: [{ home }] } });
  assert.equal(result.ok, false);
  assert.match(result.detail, /openai\/gpt-6\.1-sol-fast, openai\/gpt-6\.2-sol-fast/);
});

test("check 'codex sessions': thread totals that are not the six counts fail", async (context) => {
  const nothing = codexNoUsage();
  const { total_tokens, ...five } = nothing;
  const asText = { ...nothing, input_tokens: "0" };
  for (const totals of [true, [], {}, five, asText]) {
    const root = codexDirectory(context);
    const path = codexRollout(root, { lines: [codexUsageRecord({ usage: nothing, thread_token_usage: totals })] });
    const result = await codexCheck(root);
    assert.equal(result.ok, false, JSON.stringify(totals));
    assert.ok(result.detail.includes(path), result.detail);
  }
});

test("check 'codex sessions': a record's usage that is not counts fails, equal as a number or not", async (context) => {
  const asText = [codexUsageRecord({ usage: codexUsage({ input_tokens: "1000" }), thread_token_usage: codexUsage() })];
  // The list adds nothing, so the totals of the first record alone still agree.
  const list = [codexUsageRecord(), codexUsageRecord({ usage: [], thread_token_usage: codexUsage() })];
  for (const lines of [asText, list]) {
    const root = codexDirectory(context);
    const path = codexRollout(root, { lines });
    const result = await codexCheck(root);
    assert.equal(result.ok, false, result.detail);
    assert.ok(result.detail.includes(`${path}: a record's usage`), result.detail);
  }
});

test("check 'codex sessions': every file that does not reconcile is named", async (context) => {
  const root = codexDirectory(context);
  const lines = codexLines({ threadTotal: { input_tokens: 1 } });
  const paths = ["rollout-a.jsonl", "rollout-b.jsonl"].map((name) => codexRollout(root, { name, lines }));
  const result = await codexCheck(root);
  assert.equal(result.ok, false);
  for (const path of paths) assert.ok(result.detail.includes(path), result.detail);
});

test("check 'models priced': leaves out Codex records without tokens", async (context) => {
  const lines = (model) => [codexSessionMeta(), codexTurnContext(model), codexUsageRecord({ usage: codexNoUsage() })];
  const root = codexDirectory(context);
  codexRollout(root, { lines: lines("unknown-of-the-device") });
  const home = codexDirectory(context);
  codexRollout(join(home, ".codex", "sessions"), { lines: lines("unknown-of-a-home") });
  const pricing = new Pricing(table({}), {});
  const result = await check("models priced")({ pricing, ...codexContext(root), config: { homes: [{ home }] } });
  assert.equal(result.ok, true, result.detail);
});

// --- antigravity (feature 0003) --------------------------------------------

function antigravityDirectory(context) {
  const root = mkdtempSync(join(tmpdir(), "harness-usage-doctor-antigravity-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

const agyConversation = (id, generations, steps = [{ idx: 0, seconds: 1796637600 }]) => ({ id, steps, generations });
const agyUnfinished = () => agyGeneration({ usage: null, model: null, responseId: null });
const antigravityCheck = (root) => check("antigravity conversations")({ agEnabled: true, agRoot: root });

test("check 'antigravity conversations': absent when disabled, fails without the directory", async (context) => {
  assert.equal(await check("antigravity conversations")({ agEnabled: false }), null);
  const result = await antigravityCheck(join(antigravityDirectory(context), "missing"));
  assert.equal(result.ok, false);
  assert.match(result.detail, /path not found/);
});

test("check 'antigravity conversations': counts conversations, model calls and events", async (context) => {
  const root = antigravityRoot(antigravityDirectory(context), {
    conversations: [
      agyConversation("conv-a", [agyGeneration(), agyGeneration({ responseId: "resp-2" }), agyUnfinished()]),
      agyConversation("conv-b", [agyGeneration({ responseId: "resp-3" })]),
    ],
  });
  const result = await antigravityCheck(root);
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /^2 conversations, 4 rows with a model call, 3 events, 1 without token counters at /);
});

test("check 'antigravity conversations': fails, naming it, on a row that lacks what a row has", async (context) => {
  const broken = {
    "no model name": agyConversation("broken", [agyGeneration({ model: null })]),
    "no response_id": agyConversation("broken", [agyGeneration({ responseId: null })]),
    "no step time": agyConversation("broken", [agyGeneration()], []),
  };
  for (const [problem, conversation] of Object.entries(broken)) {
    const root = antigravityRoot(antigravityDirectory(context), { conversations: [conversation] });
    const result = await antigravityCheck(root);
    assert.equal(result.ok, false, problem);
    assert.ok(result.detail.includes(`broken: ${problem}`), result.detail);
  }
});

test("check 'antigravity conversations': a database it cannot read fails and is named", async (context) => {
  const root = antigravityRoot(antigravityDirectory(context), {
    conversations: [agyConversation("conv-a", [agyGeneration()])],
  });
  writeFileSync(join(root, "conversations", "damaged.db"), "not a database ".repeat(60));
  const result = await antigravityCheck(root);
  assert.equal(result.ok, false);
  assert.match(result.detail, /damaged: cannot read/);
});

test("check 'antigravity conversations': fails when most model calls have no token counters", async (context) => {
  const withUnfinished = async (first, second) => {
    const calls = (id, count) => [
      agyGeneration({ responseId: id }),
      ...Array.from({ length: count }, agyUnfinished),
    ];
    const root = antigravityRoot(antigravityDirectory(context), {
      conversations: [agyConversation("conv-a", calls("a", first)), agyConversation("conv-b", calls("b", second))],
    });
    return antigravityCheck(root);
  };
  const few = await withUnfinished(1, 0);
  assert.equal(few.ok, true, few.detail);
  const most = await withUnfinished(2, 1);
  assert.equal(most.ok, false, most.detail);
});

function antigravityHome(context) {
  const home = antigravityDirectory(context);
  const root = antigravityRoot(join(home, ".gemini", "antigravity-cli"), {
    conversations: [agyConversation("conv-a", [agyGeneration(), agyGeneration({ responseId: "resp-2" })])],
  });
  const run = () => check("extra homes")({ config: { homes: [{ home }] }, agEnabled: true });
  return { path: join(root, "conversations", "conv-a.db"), run };
}

test("check 'extra homes': counts a home's Antigravity events", async (context) => {
  const result = await antigravityHome(context).run();
  assert.equal(result.ok, true, result.detail);
  assert.match(result.detail, /\(2 antigravity events\)$/);
});

test("check 'extra homes': an Antigravity database outside its home or unreadable fails", async (context) => {
  const linked = antigravityHome(context);
  const outside = join(antigravityDirectory(context), "outside.db");
  writeFileSync(outside, "");
  rmSync(linked.path);
  symlinkSync(outside, linked.path);
  const refused = await linked.run();
  assert.equal(refused.ok, false);
  assert.ok(refused.detail.includes(`not a file inside its home: ${linked.path}`), refused.detail);

  const damaged = antigravityHome(context);
  writeFileSync(damaged.path, "not a database ".repeat(60));
  const unreadable = await damaged.run();
  assert.equal(unreadable.ok, false);
  assert.ok(unreadable.detail.includes(`cannot read ${damaged.path}`), unreadable.detail);
});

// --- unit traces (unit 0022) --------------------------------------------------

// A sandbox whose user and one extra home may hold a trace, with `units` enabled.
function tracedSandbox(context) {
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  const box = join(sandbox.dir, "box");
  mkdirSync(box);
  const config = { features: { units: true }, homes: [{ home: box, project: "container" }] };
  sandbox.writeConfig(config);
  return { sandbox, box, config };
}

const unitTraces = (sandbox) => sandbox.run("doctor", "--only", "unit traces");

test("unit traces: absent with units disabled", (context) => {
  const { sandbox } = tracedSandbox(context);
  sandbox.writeConfig({ features: { units: false } });
  assert.doesNotMatch(unitTraces(sandbox).stdout, /unit traces/);
});

test("unit traces: passes without any trace and says so", (context) => {
  const { sandbox } = tracedSandbox(context);
  const result = unitTraces(sandbox);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /\[ok {2}\] unit traces\n\s+no trace/);
});

test("unit traces: counts per trace the labels, those without stored usage and the lines left out", (context) => {
  const { sandbox, box, config } = tracedSandbox(context);
  const root = join(sandbox.home, ".claude", "projects");
  sandbox.writeConfig({ ...config, sources: { "claude-code": { root } } });
  ccSession(sandbox.home, [ccTurn("req-1")]);
  writeTrace(sandbox.home, [
    traceLine(), traceLine({ session: "unknown-session", unit: "0099-secret" }), traceLine({ role: null }), "{half",
  ]);
  writeTrace(box, [traceLine({ unit: "u".repeat(501) })]);
  assert.equal(sandbox.run("sync", "--no-ship").code, 0);
  const result = unitTraces(sandbox);
  assert.equal(result.code, 0, result.stdout);
  assert.match(result.stdout, /~: 2 labels, 1 without stored usage, left out: 1 no role, 1 not of the contract's form/);
  assert.match(result.stdout, /box: 0 labels, 0 without stored usage, left out: 1 outside the bounds/);
  assert.doesNotMatch(result.stdout, /0099-secret|unknown-session|uuuu/);
});

for (const [name, over] of [["another version", { version: 2 }], ["an unknown harness", { harness: "copilot" }]]) {
  test(`unit traces: fails on a line of ${name}, naming the trace`, (context) => {
    const { sandbox, box } = tracedSandbox(context);
    const path = writeTrace(box, [traceLine(over)]);
    const result = unitTraces(sandbox);
    assert.equal(result.code, 1);
    assert.match(result.stdout, /\[FAIL\] unit traces/);
    assert.ok(result.stdout.includes(path), result.stdout);
  });
}

test("unit traces: fails on a trace that is refused, naming it", (context) => {
  const { sandbox, box } = tracedSandbox(context);
  const outside = writeTrace(sandbox.home, [traceLine()]);
  const path = join(box, ...TRACE_PATH);
  mkdirSync(join(path, ".."), { recursive: true });
  symlinkSync(outside, path);
  const result = unitTraces(sandbox);
  assert.equal(result.code, 1);
  assert.ok(result.stdout.includes(path), result.stdout);
});

test("unit traces: fails on a trace that cannot be read, naming it",
  { skip: process.getuid?.() === 0 && "root reads any file" }, (context) => {
    const { sandbox } = tracedSandbox(context);
    const path = writeTrace(sandbox.home, [traceLine()]);
    chmodSync(path, 0o000);
    const result = unitTraces(sandbox);
    chmodSync(path, 0o600);
    assert.equal(result.code, 1);
    assert.ok(result.stdout.includes(path), result.stdout);
  });

test("unit traces: counts a label once, however many lines give it", (context) => {
  const { sandbox } = tracedSandbox(context);
  writeTrace(sandbox.home, [traceLine(), traceLine(), traceLine({ author: "another" }), traceLine({ version: 2 })]);
  assert.match(unitTraces(sandbox).stdout, /~: 1 labels, 1 without stored usage, left out: 1 another version/);
});

// The stored attribution (unit 0027)

test("doctor on a database without migration 007 fails its schema check, and passes after it", async (context) => {
  const postgres = throwawayPostgres();
  context.after(postgres.stop);
  const sandbox = scratch();
  context.after(sandbox.cleanup);
  const db = await postgres.database();
  await db.query(`
    DROP VIEW usage_attributed_price, usage_attributed, usage_scenario_name;
    DROP FUNCTION usage_attribution_lock(), usage_event_attribute(), usage_label_attribute() CASCADE;
    DROP FUNCTION usage_event_label(text, text, text, text, text, timestamptz);
    ALTER TABLE usage_event DROP COLUMN label_key;`);
  await db.query(migration("006-add-unit-labels.sql"));
  sandbox.writeConfig({ postgres: { dsn: db.dsn } });
  const without = sandbox.run("doctor", "--only", "postgres schema");
  assert.equal(without.code, 1, without.stdout);
  assert.match(without.stdout, /usage_event\.label_key.*trigger usage_label_attribute/);
  await db.query(migration("007-store-attribution.sql"));
  const migrated = sandbox.run("doctor", "--only", "postgres schema");
  assert.equal(migrated.code, 0, migrated.stdout);
});
