// `harness-usage doctor` — preflight and regression checks.
//
// Each check is a named function of a shared context. It returns { ok, detail },
// or null to mean "not applicable" (omitted from the output), or throws — a
// throw becomes { ok: false, detail: err.message } for THAT check only, so one
// failure can never take the rest down with it (commit 8c4d862).
//
// The checks that read a transcript, the OpenCode DB, Junie's sessions, Codex's
// rollouts or Antigravity's conversations import the sources' own parsers
// (parseRecord / providerOf / listTranscripts / listModels / listSessions /
// reconcileSessions / listRollouts / reconcileRollouts / listConversations /
// readConversation) rather than re-implementing them: there is one definition of
// "which model is this", so doctor and extraction cannot disagree (review finding
// C7).

import { existsSync, lstatSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { inspectInstallation } from "./installation.js";
import { loadConfig, expandHome, CONFIG_PATH, DATA_DIR } from "./config.js";
import { LocalStore } from "./local-store.js";
import { FEATURE_FLAGS, checkFeatureFlags, featureEnabled } from "./features.js";
import { READS_MISSED_KEY } from "./sync.js";
import { readTrace, tracesOf } from "./traces.js";
import { LEFT_OUT } from "./trace-line.js";
import { loadPricing, hasTokens } from "./pricing.js";
import { PostgresSink } from "./sink-postgres.js";
import { parseDsn } from "./postgres-password.js";
import {
  reconcile, listModels, countHomeDatabaseEvents, describeDatabase, readCalls, schemaOf,
} from "./sources/opencode.js";
import { DatabaseSync } from "node:sqlite";
import { scanRecord } from "./sources/claude-code-reads.js";
import { readKey, labelKey } from "./record.js";
import { parseRecord, providerOf, listTranscripts, countHomeEvents } from "./sources/claude-code.js";
import {
  listSessions,
  readIndex,
  reconcileSessions,
  sessionMeta,
  summarizeHomeSession,
} from "./sources/junie.js";
import { listRollouts, reconcileRollouts, summarizeHomeRollout } from "./sources/codex.js";
import { listConversations, readConversation, summarizeHome } from "./sources/antigravity.js";
import { NO_CURSORS, readAppendedLines } from "./sources/appended-lines.js";
import { providerFromModel } from "./sources/model-vendor.js";
import { projectRootOf } from "./project.js";
import { databaseInHome, expandHomes, fileInHome, homeInputPath } from "./homes.js";
import { findUnlistedHomes } from "./unlisted-homes.js";
import { backupDir, newestDump } from "./backup.js";
import { homedir } from "node:os";

// Dedupe regression. The absolute totals drift up as the machine keeps being
// used, so the hard assertion is on the naive/deduped RATIO, which is stable:
// Claude Code repeats usage on ~62% of requestIds, so a naive sum is ~2.2-2.5x
// the deduped one. A dedupe bug collapses that ratio to ~1.0. The 2026-09-09
// absolute figures (see plans/001) are reported for reference only.
const CC_BASELINE = {
  measuredOn: "2026-09-09",
  dedupedOutputTokens: 2_290_000, // naive sum ~5.17M  -> ratio ~2.26
  dedupedCacheCreation: 8_370_000, // naive sum ~18.45M -> ratio ~2.20
  minRatio: 1.5, // dedupe is clearly doing something
};

// The check registry — order IS the output order. runDoctor() with no `only`
// produces the same array, in the same order, with the same names and details,
// as the flat function it replaced.
export const CHECKS = [
  { name: "config file", run: checkConfigFile },
  { name: "feature flags", run: checkFeatureFlagsSet },
  { name: "device name", run: checkDeviceName },
  { name: "data dir", run: checkDataDir },
  { name: "installation", run: checkInstallation },
  { name: "claude-code transcripts", run: checkClaudeCodeTranscripts },
  { name: "claude-code dedupe regression", run: checkClaudeCodeDedupe },
  { name: "opencode db", run: checkOpenCodeDb },
  { name: "opencode reconciliation", run: checkOpenCodeReconciliation },
  { name: "junie sessions", run: checkJunieSessions },
  { name: "codex sessions", run: checkCodexSessions },
  { name: "antigravity conversations", run: checkAntigravityConversations },
  { name: "reads recorded", run: checkReadsRecorded },
  { name: "unit traces", run: checkUnitTraces },
  { name: "extra homes", run: checkExtraHomes },
  { name: "unlisted homes", run: checkUnlistedHomes },
  { name: "price table", run: checkPriceTable },
  { name: "reasoning tokens billed", run: checkReasoningBilled },
  { name: "scenarios resolve", run: checkScenariosResolve },
  { name: "cost reproducible from stored rates", run: checkCostReproducible },
  { name: "price table freshness", run: checkPriceTableFreshness },
  { name: "override drift", run: checkOverrideDrift },
  { name: "no unpriced billable events", run: checkNoUnpricedBillable },
  { name: "models priced", run: checkModelsPriced },
  { name: "postgres connection", run: checkPostgresConnection },
  { name: "postgres schema", run: checkPostgresSchema },
  { name: "last sync", run: checkLastSync },
  { name: "last ship", run: checkLastShip },
  { name: "last backup", run: checkLastBackup },
  { name: "projects are repo roots", run: checkProjectsAreRoots },
];

export const CHECK_NAMES = CHECKS.map((c) => c.name);

/**
 * Run the checks. `only` (array of names) restricts the run — the payoff of the
 * registry — but with no argument the result is byte-identical to before.
 *
 * Context is built once: config, the price table, and a single LocalStore that
 * the store-reading checks share (previously two were opened and closed inside
 * blocks). The Postgres pair shares one sink via ctx.
 */
export async function runDoctor({ only = null } = {}) {
  const config = await loadConfig();
  // Loaded up front: the reasoning probe prices thinking tokens with it.
  const pricing = await loadPricing({
    modelsJsonPath: config.pricing.modelsJson,
    catalogDbPath: config.pricing.catalogDb,
    overridesPath: config.pricing.overrides,
  });
  const store = new LocalStore();

  // The expensive things are each done at most once, on demand, and shared by
  // whichever checks need them — memoised on the context rather than passed
  // between checks through mutable fields. That side channel (a check stashing
  // state for a later one) made `doctor --only "postgres schema"` a no-op when
  // run alone, in a registry whose whole point is checks that stand on their
  // own (review finding C1).
  let pgSink = null;
  const ctx = {
    config,
    pricing,
    store,
    ccEnabled: config.sources["claude-code"]?.enabled !== false,
    ccRoot: expandHome(config.sources["claude-code"].root),
    ocEnabled: config.sources.opencode?.enabled !== false,
    ocDb: expandHome(config.sources.opencode.db),
    jnEnabled: config.sources.junie?.enabled !== false,
    jnRoot: expandHome(config.sources.junie.root),
    cxEnabled: config.sources.codex?.enabled !== false,
    cxRoot: expandHome(config.sources.codex.root),
    agEnabled: config.sources.antigravity?.enabled !== false,
    agRoot: expandHome(config.sources.antigravity.root),

    // One walk of the transcripts, yielding both the dedupe totals and the set
    // of models in use — the dedupe and models-priced checks used to walk and
    // fully parse every line separately (review finding C3).
    ccScan() {
      this._ccScan ??= scanTranscripts(this.ccRoot);
      return this._ccScan;
    },

    // One read of the Junie sessions, for their check and for models priced.
    jnScan() {
      this._jnScan ??= reconcileSessions(this.jnRoot);
      return this._jnScan;
    },

    // One read of the Codex rollouts, for their check and for models priced.
    cxScan() {
      this._cxScan ??= reconcileRollouts(this.cxRoot);
      return this._cxScan;
    },

    // One Postgres connection, pinged and schema-checked once; the connection
    // and schema checks both await it. The sink is closed in runDoctor's finally.
    postgres() {
      this._pg ??= (async () => {
        pgSink = new PostgresSink(this.config);
        const ok = await pgSink.ping();
        const gaps = await pgSink.schemaGaps();
        return { ok, gaps };
      })();
      return this._pg;
    },
  };

  const checks = [];
  try {
    for (const { name, run } of CHECKS) {
      if (only && !only.includes(name)) continue;
      let result;
      try {
        result = await run(ctx);
      } catch (err) {
        result = { ok: false, detail: err.message };
      }
      if (result == null) continue; // not applicable — omit
      checks.push({ name, ok: result.ok, detail: result.detail });
    }
  } finally {
    if (pgSink) await pgSink.close();
    store.close();
  }
  return checks;
}

// --- checks ----------------------------------------------------------------

function checkConfigFile(ctx) {
  return {
    ok: Boolean(ctx.config._path),
    detail: ctx.config._path
      ? ctx.config._path
      : `not found at ${CONFIG_PATH} — running on defaults (no DSN)`,
  };
}

function checkFeatureFlagsSet(ctx) {
  return checkFeatureFlags({
    features: ctx.config.features,
    expected: FEATURE_FLAGS,
    path: ctx.config._path || CONFIG_PATH,
  });
}

function checkDeviceName(ctx) {
  return { ok: true, detail: ctx.config.device };
}

function checkDataDir() {
  return { ok: true, detail: DATA_DIR };
}

function checkInstallation() {
  return inspectInstallation(fileURLToPath(new URL("../..", import.meta.url)));
}

async function checkClaudeCodeTranscripts(ctx) {
  if (!ctx.ccEnabled) return null;
  if (!existsSync(ctx.ccRoot)) return { ok: false, detail: `path not found: ${ctx.ccRoot}` };
  const files = await listTranscripts(ctx.ccRoot);
  return { ok: files.length > 0, detail: `${files.length} files at ${ctx.ccRoot}` };
}

async function checkClaudeCodeDedupe(ctx) {
  if (!ctx.ccEnabled || !existsSync(ctx.ccRoot)) return null;
  const { totals } = await ctx.ccScan();
  const outRatio = totals.output ? totals.naiveOutput / totals.output : 1;
  const ccRatio = totals.cacheCreation
    ? totals.naiveCacheCreation / totals.cacheCreation
    : 1;
  // The ratio is measured on requests without partial output (bug 0004). When
  // every request has partial output there is nothing to measure it on. A scan
  // without any request is not such a sample, and fails as before.
  const allStreamed = totals.uniqueRequests > 0 && totals.partialOutputRequests === totals.uniqueRequests;
  const ratioApplies = !allStreamed;
  const ratioOk = !ratioApplies || (outRatio >= CC_BASELINE.minRatio && ccRatio >= CC_BASELINE.minRatio);
  const ok = ratioOk && totals.usageConflicts === 0;
  return {
    ok,
    detail:
      `deduped output=${fmtM(totals.output)} vs naive ${fmtM(totals.naiveOutput)} (${outRatio.toFixed(2)}x), ` +
      `cache-creation=${fmtM(totals.cacheCreation)} vs naive ${fmtM(totals.naiveCacheCreation)} (${ccRatio.toFixed(2)}x); ` +
      (ratioApplies ? `need >=${CC_BASELINE.minRatio}x. ` : "ratio not applicable, every request streamed. ") +
      `ref ${CC_BASELINE.measuredOn}: output≈${fmtM(CC_BASELINE.dedupedOutputTokens)}, cache≈${fmtM(CC_BASELINE.dedupedCacheCreation)}. ` +
      `${totals.multiUsageRequests}/${totals.uniqueRequests} requestIds repeat usage; ` +
      `${totals.partialOutputRequests} with partial output while streaming; ` +
      `${totals.usageConflicts} usage conflicts (must be 0)`,
  };
}

function checkOpenCodeDb(ctx) {
  if (!ctx.ocEnabled) return null;
  if (!existsSync(ctx.ocDb)) return { ok: false, detail: `path not found: ${ctx.ocDb}` };
  // plans/025: a 1.x part, a 2.x part (OpenCode 2), or both while and after
  // OpenCode 2 converts a 1.x database.
  try {
    const d = describeDatabase(ctx.ocDb);
    const parts = [];
    if (d.v1) parts.push(`${d.v1.messages} messages / ${d.v1.sessions} sessions (1.x)`);
    if (d.v2) {
      const phase = d.phase ? `, conversion ${d.phase}` : "";
      parts.push(`${d.v2.messages} messages / ${d.v2.sessions} sessions (2.x${phase})`);
    }
    return { ok: true, detail: `${parts.join(", ")} at ${ctx.ocDb}` };
  } catch (err) {
    return { ok: false, detail: `cannot read ${ctx.ocDb}: ${err.message}` };
  }
}

// Feature 0012: every call of the read tool of the device's own transcripts and
// database is either a read in the local store or left out for a reason of the
// spec (failed, a directory, an image or a PDF, not completed). Those are
// classified by the extractor's own functions. A call whose result came after
// the last sync began cannot have been recorded yet, so it is not held.
async function checkReadsRecorded(ctx) {
  if (!featureEnabled(ctx.config, "reads")) return null;
  if (!ctx.ccEnabled && !ctx.ocEnabled) return null;
  if (ctx.store.getKV("sync:last_run") == null) return { ok: true,
    detail: "no sync yet, nothing to hold the reads against" };
  if (ctx.store.getKV(READS_MISSED_KEY) !== null) return { ok: true,
    detail: "the last sync ran with features.reads disabled; reads are recorded from the next sync" };
  // A device whose last sync predates this check has no start recorded, and every call is held.
  const started = ctx.store.getKV("sync:last_run_started");
  const cutoff = started == null ? Infinity : Number(started) * 1000;

  const tally = { recorded: 0, "left out": 0, later: 0 };
  let problem = null;
  const hold = (outcome, where, callId, key, time) => {
    if (outcome === "unrecognised") return (problem ??= `${where}: call ${callId} has an unrecognised result`);
    if (outcome !== "read") return void tally["left out"]++;
    if (time >= cutoff) return void tally.later++;
    if (ctx.store.hasRead(key)) return void tally.recorded++;
    return (problem ??= `${where}: call ${callId} is not in the local store`);
  };

  if (ctx.ccEnabled && existsSync(ctx.ccRoot)) {
    for (const path of await listTranscripts(ctx.ccRoot)) await holdTranscript(path, hold);
  }
  if (ctx.ocEnabled && existsSync(ctx.ocDb)) holdOpenCodeDatabase(ctx.ocDb, hold);

  const counts = `${tally.recorded} recorded, ${tally["left out"]} left out, ${tally.later} after the last sync began`;
  return problem ? { ok: false, detail: `${problem} (${counts})` } : { ok: true, detail: counts };
}

// Unit 0022: the session traces, read as the sync reads them. It fails for a trace that is there and not read, and
// for a line of a form this version does not know, which a newer AgentRite would write. A line that is no JSON does
// not fail it, as a write that is cut short leaves one. Nothing a line holds is printed.
async function checkUnitTraces(ctx) {
  if (!featureEnabled(ctx.config, "units")) return null;
  const options = { device: ctx.config.device, detectRoot: ctx.config.project?.detectRoot !== false };
  const withUsage = ctx.store.sessionsWithUsage();
  const lines = [];
  let ok = true;
  for (const trace of tracesOf(ctx.config)) {
    const report = await reportTrace(trace, options, withUsage);
    if (!report) continue;
    ok &&= report.ok;
    lines.push(report.line);
  }
  return { ok, detail: lines.join("; ") || "no trace in the user's home or an extra one" };
}

// `{ ok, line }` of one trace, or null where there is none.
async function reportTrace(trace, options, withUsage) {
  let read;
  try {
    read = await readTrace(trace, options);
  } catch (err) {
    return { ok: false, line: `cannot read ${trace.path}: ${err.code ?? err.message}` };
  }
  const { state, labels, leftOut } = read;
  if (state === "absent") return null;
  if (state === "refused") return { ok: false, line: notInHome(trace.path) };
  // A line written twice, or two that differ in nothing a label holds, are one label.
  const distinct = [...new Map(labels.map((label) => [labelKey(label), label])).values()];
  const unmatched = distinct.filter(({ home, harness, session_id }) =>
    !withUsage.has(JSON.stringify([home, harness, session_id]))).length;
  const reasons = Object.entries(leftOut).map(([reason, count]) => `${count} ${reason}`).join(", ");
  const unknown = Boolean(leftOut[LEFT_OUT.version] || leftOut[LEFT_OUT.harness]);
  return {
    ok: !unknown,
    line:
      `${tildify(trace.home)}: ${distinct.length} labels, ${unmatched} without stored usage` +
      (reasons ? `, left out: ${reasons}` : "") +
      (unknown ? ` in ${trace.path}` : ""),
  };
}

async function holdTranscript(path, hold) {
  const pending = {};
  for await (const { line } of readAppendedLines({ store: NO_CURSORS, path, full: true })) {
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    for (const call of scanRecord(record, pending)) {
      const key = call.outcome === "read" ? readKey({ harness: "claude-code", session_id: call.session_id,
        call_id: call.call_id }) : null;
      hold(call.outcome, path, call.call_id, key, Date.parse(call.ts));
    }
  }
}

function holdOpenCodeDatabase(path, hold) {
  let db;
  try {
    db = new DatabaseSync(path, { readOnly: true });
    const schema = schemaOf(db);
    for (const { row, outcome, read, callId } of readCalls(db, schema)) {
      const key = readKey({ harness: "opencode", session_id: row.session_id, call_id: callId });
      hold(outcome, path, callId, key, read?.ts);
    }
  } catch {
    // The "opencode db" check says why a database cannot be read.
  } finally {
    db?.close();
  }
}

// plans/025: 1.x over `session`; 2.x over every `session_v2` session, on what
// extraction reads for it — its 1.x messages (a converted session's 2.x copy
// lacks its compaction calls' tokens) plus its 2.x-only messages, so a session
// that resumed under OpenCode 2 is checked too (review finding R3). Bug 0014:
// OpenCode 2 also adds the usage of a title, a compaction and a generation
// request to the rollup alone, which the source records as the session's
// remainder, so the 2.x part adds it and fails only where the messages hold
// more than the rollup.
function checkOpenCodeReconciliation(ctx) {
  if (!ctx.ocEnabled || !existsSync(ctx.ocDb)) return null;
  const rec = reconcile(ctx.ocDb);
  const parts = [];
  let ok = true;
  let firstMismatch = null;
  for (const [part, label] of [
    ["v1", "1.x: %s sessions reconcile per-message sums vs rollup columns"],
    ["v2", "2.x: %s sessions reconcile (1.x messages plus 2.x-only messages plus the remainder vs session_v2 rollups)"],
  ]) {
    const r = rec[part];
    if (!r) continue;
    if (r.ok !== r.total) ok = false;
    firstMismatch ??= r.mismatches[0] ?? null;
    parts.push(label.replace("%s", `${r.ok}/${r.total}`));
    if (part === "v2") parts.push(remainderDetail(r));
  }
  if (!parts.length) return { ok: false, detail: `no OpenCode tables in ${ctx.ocDb}` };
  return {
    ok,
    detail: parts.join("; ") + (firstMismatch ? ` — first mismatch: ${JSON.stringify(firstMismatch)}` : ""),
  };
}

function remainderDetail({ remainders, remainderTokens: tokens }) {
  const total = Object.values(tokens).reduce((sum, count) => sum + count, 0);
  return (
    `${remainders} with a remainder of ${total} tokens (input ${tokens.input}, output ${tokens.output}, ` +
    `reasoning ${tokens.reasoning}, cache read ${tokens.cache_read}, cache write ${tokens.cache_write})`
  );
}

// The response events summed per agent and model against Junie's own totals
// (feature 0001). A change of its format shows as a mismatch.
async function checkJunieSessions(ctx) {
  if (!ctx.jnEnabled) return null;
  if (!existsSync(ctx.jnRoot)) return { ok: false, detail: `path not found: ${ctx.jnRoot}` };
  const { sessions, responses, withoutSummary, withoutCreatedAt, mismatches } = await ctx.jnScan();
  return {
    ok: mismatches.length === 0,
    detail:
      `${sessions} sessions, ${responses} response events at ${ctx.jnRoot}` +
      (withoutSummary ? `; ${withoutSummary} with usage and no summary.json, not reconciled` : "") +
      (withoutCreatedAt ? `; ${withoutCreatedAt} with usage and no creation time, left unread by the sync` : "") +
      (mismatches.length
        ? `; ${mismatches.length} not reconciling with summary.json, first: ${mismatches[0]}`
        : ""),
  };
}

// Each rollout's records summed against the thread totals Codex wrote itself
// (feature 0002). A change of its format shows as a mismatch, or as token_count
// lines with no record beside them.
async function checkCodexSessions(ctx) {
  if (!ctx.cxEnabled) return null;
  if (!existsSync(ctx.cxRoot)) return { ok: false, detail: `path not found: ${ctx.cxRoot}` };
  const { files, records, withoutResponseId, withoutShape, mismatches } = await ctx.cxScan();
  return {
    ok: mismatches.length === 0,
    detail:
      `${files} rollout files, ${records} records at ${ctx.cxRoot}` +
      (withoutResponseId ? `; ${withoutResponseId} without a response_id, not recorded` : "") +
      (withoutShape ? `; ${withoutShape} without the shape to be keyed, not recorded` : "") +
      (mismatches.length ? `; ${mismatches.length} files not reconciling: ${mismatches.join("; ")}` : ""),
  };
}

// Antigravity keeps usage in messages whose schema is not published, and has no
// totals to reconcile with (feature 0003). A change of its format shows as a row
// with counters that lacks what every one seen had, or as model calls that
// mostly have no counters.
async function checkAntigravityConversations(ctx) {
  if (!ctx.agEnabled) return null;
  if (!existsSync(ctx.agRoot)) return { ok: false, detail: `path not found: ${ctx.agRoot}` };
  const conversations = await listConversations(ctx.agRoot);
  let modelCalls = 0;
  let withoutCounters = 0;
  let events = 0;
  const problems = [];
  for (const { conversationId, path } of conversations) {
    try {
      const read = readConversation(path, { conversationId });
      modelCalls += read.modelCalls;
      withoutCounters += read.withoutCounters;
      events += read.events.length;
      problems.push(...[...new Set(read.problems)].map((problem) => `${conversationId}: ${problem}`));
    } catch (error) {
      problems.push(`${conversationId}: cannot read: ${error.message}`);
    }
  }
  if (withoutCounters > modelCalls - withoutCounters) {
    problems.push("most rows with a model call have no token counters: has the format changed?");
  }
  return {
    ok: problems.length === 0,
    detail:
      `${conversations.length} conversations, ${modelCalls} rows with a model call, ${events} events, ` +
      `${withoutCounters} without token counters at ${ctx.agRoot}` +
      (problems.length ? `; ${problems.join("; ")}` : ""),
  };
}

function checkPriceTable(ctx) {
  // A source that is present but unusable does not fail this check while the
  // other one loads, but it is named: on a device that moved, models.json is
  // ageing, and "price table freshness" alone would not say why (plans/025, R1
  // and R4). With no usable source the check fails.
  const { tableError, modelsPath, ignored = [] } = ctx.pricing.meta;
  return {
    ok: !tableError,
    detail:
      (tableError
        ? `failed to load ${modelsPath}: ${tableError.message}`
        : `${countModels(ctx.pricing.table)} models from ${modelsPath}`) +
      (ignored.length ? `; ignored: ${ignored.join("; ")}` : ""),
  };
}

// Regression guard for the bug where extraction normalized reasoning OUT of
// output_tokens while pricing still assumed it was IN, billing Anthropic
// thinking tokens at $0. A unit probe so it cannot drift with the dataset.
function checkReasoningBilled(ctx) {
  const probe = {
    provider: "anthropic",
    model: "claude-opus-5",
    input_tokens: 0,
    output_tokens: 0,
    reasoning_tokens: 1_000_000,
    cache_read_tokens: 0,
    cache_write_5m_tokens: 0,
    cache_write_1h_tokens: 0,
  };
  // A stale price table has no anthropic/claude-opus-5 entry; reading .card.base
  // off that miss must fail THIS check and nothing else.
  const probeCard = ctx.pricing.resolve("anthropic", "claude-opus-5").card;
  if (!probeCard) {
    return {
      ok: false,
      detail:
        `cannot run: no rate card for anthropic/claude-opus-5 in ${ctx.pricing.meta.modelsPath} — ` +
        `the table is refreshed by OpenCode, so a copy older than the model predates it. ` +
        `Refresh it, or pin the model in pricing-overrides.json`,
    };
  }
  const probeCost = ctx.pricing.price(probe, "free").cost_usd;
  const expectedProbe = probeCard.base.output;
  return {
    ok: Math.abs(probeCost - expectedProbe) < 1e-6,
    detail:
      `1M reasoning tokens on claude-opus-5 = $${probeCost} (must be $${expectedProbe}; ` +
      `$0 means the reasoning-exclusion regression is back)`,
  };
}

function checkScenariosResolve(ctx) {
  const scenarios = ctx.config.scenarios || [];
  if (!scenarios.length) return null;
  const unresolved = scenarios.filter((s) => !ctx.pricing.resolveKey(s).card);
  return {
    ok: unresolved.length === 0,
    detail: unresolved.length
      ? `no rate card for: ${unresolved.join(", ")}`
      : scenarios.map((s) => `${s} [${ctx.pricing.cacheModelOf(s)}]`).join(", "),
  };
}

// Cost must be reproducible from the stored inputs alone (plans/003): recompute
// from the persisted rates and compare. The one invariant that does not require
// trusting the pricing code path that produced the number.
function checkCostReproducible(ctx) {
  let total = 0;
  let checked = 0;
  let bad = 0;
  let unrated = 0;
  let firstBad = null;
  for (const e of ctx.store.allEvents()) {
    total++;
    if (e.rate_input == null) {
      // No rate card at all (ollama and friends): genuinely unpriceable, not
      // stale. Must not be reported as something a backfill would fix.
      if (e.priced_by === "none") unrated++;
      continue;
    }
    checked++;
    const recomputed =
      (e.input_tokens * e.rate_input +
        (e.output_tokens + e.reasoning_tokens) * e.rate_output +
        e.cache_read_tokens * e.rate_cache_read +
        e.cache_write_5m_tokens * e.rate_cache_write_5m +
        e.cache_write_1h_tokens * e.rate_cache_write_1h) /
      1e6;
    if (Math.abs(recomputed - e.cost_usd) > 1e-6) {
      bad++;
      firstBad ??= `${e.message_id}: stored $${e.cost_usd} vs recomputed $${recomputed.toFixed(6)}`;
    }
  }
  return {
    ok: bad === 0,
    detail:
      total === 0
        ? "no events stored yet"
        : `${checked}/${total} events carry rates; ${bad} mismatch` +
          (firstBad ? ` — e.g. ${firstBad}` : "") +
          (unrated ? `; ${unrated} have no rate card (local/unpriced — expected)` : "") +
          (total - checked - unrated > 0
            ? `; ${total - checked - unrated} priced but missing rates — run 'harness-usage reprice --model <provider/model>' (a backfill reuses the frozen nulls)`
            : ""),
  };
}

// Under the freeze a stale table is PERMANENT damage: every event ingested while
// it is stale is valued wrongly forever. The table is maintained by OpenCode,
// and judged by the source that won (plans/025): models.json's mtime, or the
// catalogue's own updatedAt.
function checkPriceTableFreshness(ctx) {
  const { updatedAt, modelsPath } = ctx.pricing.meta;
  if (updatedAt == null) return { ok: false, detail: `no price table loaded (${modelsPath})` };
  const days = (Date.now() - updatedAt) / 86_400_000;
  return {
    ok: days <= 14,
    detail:
      `${modelsPath} last updated ${days.toFixed(1)} days ago` +
      (days > 14
        ? " — run OpenCode to refresh it; with prices frozen at ingest, stale rates are baked in permanently"
        : ""),
  };
}

function checkOverrideDrift(ctx) {
  const { pins, checked, drift, unverifiable } = overrideDrift(ctx.pricing);
  // A pin the table cannot confirm is NOT a pass — it is exactly the one plan
  // 004 named as apt to "silently rot" (the Vercel-sourced terra-fast rate,
  // whose only table entry lives under a different provider). Report it rather
  // than count it as verified (review finding C4).
  const note = unverifiable.length
    ? ` — ${unverifiable.length} unverifiable, no table entry to check against: ${unverifiable.join(", ")}`
    : "";
  return {
    ok: drift.length === 0,
    detail: drift.length
      ? `${drift.join("; ")} — update pricing-overrides.json if the table is now right${note}`
      : `${checked}/${pins} pin(s) checked against the table, none diverging${note}`,
  };
}

// Frozen costs do not self-heal, so an event stored with no rate card stays at
// $0 until someone runs `reprice`. Local models are legitimately unpriced.
function checkNoUnpricedBillable(ctx) {
  const byModel = new Map();
  for (const e of ctx.store.allEvents()) {
    if (e.priced_by !== "none") continue;
    if (e.billing === "local") continue;
    // No tokens means $0 under any rate card: a failed request, e.g. an API 400 (plan 024).
    if (!hasTokens(e)) continue;
    const k = `${e.provider}/${e.model}`;
    byModel.set(k, (byModel.get(k) || 0) + 1);
  }
  const total = [...byModel.values()].reduce((a, b) => a + b, 0);
  return {
    ok: byModel.size === 0,
    detail:
      byModel.size === 0
        ? "every non-local event carries a rate card"
        : `${total} events with no rate card: ` +
          [...byModel].map(([k, n]) => `${k} (${n})`).join(", ") +
          ` — add to pricing-overrides.json, then 'harness-usage reprice --unpriced-only'`,
  };
}

async function checkModelsPriced(ctx) {
  const seenPairs = [];
  if (ctx.ccEnabled && existsSync(ctx.ccRoot)) {
    const { models } = await ctx.ccScan();
    for (const m of models) seenPairs.push([providerOf(m), m]);
  }
  if (ctx.ocEnabled && existsSync(ctx.ocDb)) {
    for (const pair of listModels(ctx.ocDb)) seenPairs.push(pair);
  }
  if (ctx.jnEnabled) {
    for (const model of await junieModels(ctx)) seenPairs.push([providerFromModel(model), model]);
  }
  if (ctx.cxEnabled) seenPairs.push(...(await codexPairs(ctx)));
  const unpriced = ctx.pricing.unpricedModels(seenPairs);
  return {
    ok: unpriced.length === 0,
    detail: unpriced.length
      ? `no price entry for: ${unpriced.join(", ")} — add to pricing-overrides.json`
      : `all ${seenPairs.length} provider/model pairs in use resolve to a rate card`,
  };
}

// The models of the device's Junie sessions and of those of the extra homes,
// where Junie mostly runs in a sandbox.
async function junieModels(ctx) {
  const models = new Set(existsSync(ctx.jnRoot) ? (await ctx.jnScan()).models : []);
  for (const { home } of expandHomes(ctx.config.homes)) {
    for (const model of (await junieHome(ctx, home)).models) models.add(model);
  }
  return models;
}

// The provider and model pairs of the device's Codex rollouts and of those of
// the extra homes.
async function codexPairs(ctx) {
  const pairs = new Map(existsSync(ctx.cxRoot) ? (await ctx.cxScan()).pairs : []);
  for (const { home } of expandHomes(ctx.config.homes)) {
    for (const [key, pair] of (await codexHome(ctx, home)).pairs) pairs.set(key, pair);
  }
  return [...pairs.values()];
}

async function checkPostgresConnection(ctx) {
  if (!ctx.config.postgres.dsn) return { ok: false, detail: "postgres.dsn not configured" };
  try {
    const { ok } = await ctx.postgres();
    return { ok, detail: redactDsn(ctx.config.postgres.dsn) };
  } catch (err) {
    return { ok: false, detail: `${redactDsn(ctx.config.postgres.dsn)}: ${err.message}` };
  }
}

async function checkPostgresSchema(ctx) {
  // Unconfigured, or the connection failed: reported on the connection check
  // alone, as before. Otherwise this makes its OWN connection when run in
  // isolation — it no longer depends on the connection check having run first
  // (review finding C1).
  if (!ctx.config.postgres.dsn) return null;
  let pg;
  try {
    pg = await ctx.postgres();
  } catch {
    return null;
  }
  const { missingTables, missingColumns, missingAttribution } = pg.gaps;
  const gaps = [];
  if (missingTables.length) gaps.push(`tables: ${missingTables.join(", ")}`);
  if (missingColumns.length) {
    gaps.push(`columns: ${missingColumns.map((m) => `${m.table}.${m.column}`).join(", ")}`);
  }
  if (missingAttribution.length) gaps.push(`attribution: ${missingAttribution.join(", ")}`);
  return {
    ok: gaps.length === 0,
    detail:
      gaps.length === 0
        ? "usage_event, usage_scenario complete"
        : `missing ${gaps.join("; ")} — postgres/init only runs on an empty volume, ` +
          `so apply server/postgres/migrations/ to an existing database ` +
          `(psql -f). Do NOT 'down -v' unless you mean to destroy stored history.`,
  };
}

// Liveness (plans/007). Two clocks stamped by runSync in kv: `sync:last_run`
// (extraction ran to the end, written even on --no-ship) and `sync:last_ship_ok`
// (a clean ship, nothing left queued). These are the ONLY signals that catch a
// dead timer — the outbox, Postgres and every other check froze at the last
// good run on 2026-09-17 and all looked healthy while nothing had run for 13h.
function checkLastSync(ctx) {
  return stalenessCheck(ctx, "sync:last_run", "run 'harness-usage sync'");
}

// Skipped (not applicable) when no DSN is configured: a --no-ship-only setup
// never ships, so there is no last-ship to be stale.
function checkLastShip(ctx) {
  if (!ctx.config.postgres.dsn) return null;
  return stalenessCheck(ctx, "sync:last_ship_ok", "run 'harness-usage sync'");
}

function stalenessCheck(ctx, key, absentHint) {
  const raw = ctx.store.getKV(key);
  if (raw == null) return { ok: false, detail: `never recorded — ${absentHint}` };

  const threshold = ctx.config.sync?.staleAfterMinutes ?? 60;
  const ageMin = (Date.now() / 1000 - Number(raw)) / 60;
  const when = new Date(Number(raw) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
  const age =
    ageMin < 60 ? `${Math.round(ageMin)} min ago` : `${(ageMin / 60).toFixed(1)} h ago`;
  if (ageMin <= threshold) return { ok: true, detail: `${age} (${when})` };
  return {
    ok: false,
    detail: `${age} (${when}) — exceeds sync.staleAfterMinutes=${threshold}; ${livenessHint()}`,
  };
}

// plans/019: the newest pulled dump. Skipped on a device that doesn't pull
// backups. A dump keeps the server's mtime through rsync -a, so this also
// catches a server whose nightly dump stopped while the pull keeps succeeding.
function checkLastBackup(ctx) {
  const backup = ctx.config.backup;
  if (!backup?.source) return null;
  const dir = backupDir(ctx.config);
  const newest = newestDump(dir);
  if (!newest) return { ok: false, detail: `no dump in ${tildify(dir)} — run 'harness-usage pull-backup'` };

  const threshold = backup.staleAfterHours ?? 48;
  const ageH = (Date.now() - newest.mtimeMs) / 3600_000;
  const detail = `${newest.name}, ${ageH.toFixed(1)} h old`;
  if (ageH <= threshold) return { ok: true, detail };
  return {
    ok: false,
    detail:
      `${detail} — exceeds backup.staleAfterHours=${threshold}; run 'harness-usage pull-backup', check ` +
      `'systemctl --user status harness-db-pull.service' / 'journalctl --user -u harness-db-pull', and the ` +
      `server's harness-db-backup timer`,
  };
}

// plans/008: every stored `project` should already be canonical — a repository
// root, a split sub-project (.harness-split), or a genuine non-repository. A
// value that resolves to a DIFFERENT root on this
// machine is a subdirectory that predates the fix — repairable with
// reroot-project.mjs. Skipped when detectRoot is off (raw cwds are then
// intentional). A missing path under a detectable repo is flagged too; without
// a detectable repo or split marker above it, the path stays unchanged.
function checkProjectsAreRoots(ctx) {
  if (ctx.config.project?.detectRoot === false) return null;
  let subdirs = 0;
  let events = 0;
  let example = null;
  let distinct = 0;
  for (const { project, events: n } of ctx.store.distinctProjects()) {
    if (!project) continue;
    distinct++;
    const root = projectRootOf(project);
    if (root !== project) {
      subdirs++;
      events += n;
      example ??= `${tildify(project)} → ${tildify(root)}`;
    }
  }
  return {
    ok: subdirs === 0,
    detail:
      subdirs === 0
        ? `${distinct} distinct projects, all repository roots, split sub-projects or non-repositories`
        : `${events} events under ${subdirs} subdirector${subdirs === 1 ? "y" : "ies"} of a repo root, ` +
          `e.g. ${example} — run 'node agent/scripts/reroot-project.mjs' (dry run first)`,
  };
}

function tildify(p) {
  const home = homedir();
  return p === home ? "~" : p.startsWith(home + "/") ? "~" + p.slice(home.length) : p;
}

// Where to look when the agent has stopped running — the two places that
// actually carry the failure, per platform.
function livenessHint() {
  return process.platform === "darwin"
    ? "check 'launchctl print gui/$(id -u)/com.ritenoar.harness-usage' and ~/Library/Logs/harness-usage.log"
    : "check 'systemctl --user status harness-usage.timer' / 'journalctl --user -u harness-usage'";
}

// plans/018: what the `homes` entries resolve to, and what would be read from
// each. Absent without `homes`. A home's content is untrusted, so the
// extractors skip, without failing the sync, a transcript or database that is
// not really inside its home or that cannot be read. This check is where that
// becomes visible: it reads every file the way the extractors do and names
// each one they would skip. The other checks keep reading the device's own
// home only.
async function checkExtraHomes(ctx) {
  const entries = ctx.config.homes || [];
  if (!entries.length) return null;

  const homes = expandHomes(entries);
  const lines = [];
  const problems = [];
  for (const { home, project } of homes) {
    if (!isDirectory(home)) {
      problems.push(`not found: ${home}`);
      continue;
    }
    const parts = [];

    if (ctx.ccEnabled) {
      let transcripts = [];
      try {
        transcripts = await listTranscripts(homeInputPath("claude-code", home));
      } catch (err) {
        problems.push(`cannot list transcripts of ${home}: ${err.message}`);
      }
      // Each transcript is read in full, the way the extractor reads it, so
      // that one it would give up on (no permission, say) fails here.
      let read = 0;
      let events = 0;
      const skipped = await skippedFiles(home, transcripts, async (path) => {
        events += await countHomeEvents(path);
        read++;
      });
      problems.push(...skipped);
      parts.push(`${read} transcripts with ${events} events`);
    }

    if (ctx.ocEnabled) {
      const dbPath = homeInputPath("opencode", home);
      if (!isPresent(dbPath)) {
        parts.push("no opencode db");
      } else if (!databaseInHome(home, dbPath)) {
        problems.push(notInHome(dbPath));
      } else {
        try {
          // The extractor's own read, so whatever makes it skip fails here.
          parts.push(`${countHomeDatabaseEvents(dbPath)} opencode events`);
        } catch (err) {
          problems.push(cannotRead(dbPath, err));
        }
      }
    }

    if (ctx.jnEnabled) {
      const junie = await junieHome(ctx, home);
      parts.push(`${junie.events} junie events`);
      problems.push(...junie.problems);
    }

    if (ctx.cxEnabled) {
      const codex = await codexHome(ctx, home);
      parts.push(`${codex.events} codex events`);
      problems.push(...codex.problems);
    }

    if (ctx.agEnabled) {
      const antigravity = await summarizeHome(home);
      parts.push(`${antigravity.events} antigravity events`);
      const worded = ({ path, error }) => (error ? cannotRead(path, error) : notInHome(path));
      problems.push(...antigravity.skipped.map(worded));
    }

    lines.push(`${tildify(home)} → ${tildify(project)} (${parts.join(", ") || "nothing enabled"})`);
  }

  return {
    ok: problems.length === 0,
    detail:
      `${homes.length} home${homes.length === 1 ? "" : "s"}` +
      (lines.length ? `: ${lines.join("; ")}` : "") +
      (problems.length ? ` — ${problems.join("; ")}` : ""),
  };
}

// feature 0019: a directory beside a listed home that holds events and that no entry resolves to. Absent without
// `homes`, which leaves nothing to look beside.
async function checkUnlistedHomes(ctx) {
  if (!ctx.config.homes?.length) return null;

  const enabled = {
    "claude-code": ctx.ccEnabled,
    opencode: ctx.ocEnabled,
    junie: ctx.jnEnabled,
    codex: ctx.cxEnabled,
    antigravity: ctx.agEnabled,
  };
  const harnesses = Object.keys(enabled).filter((harness) => enabled[harness]);
  const { directories, homes } = await findUnlistedHomes(ctx.config, harnesses);
  if (!directories.length) {
    return { ok: true, detail: "no unlisted home: the entries resolve to no home to look beside" };
  }
  if (!homes.length) {
    const lookedIn = directories.map(tildify).join(", ");
    return { ok: true, detail: `no unlisted home beside the listed ones, looked in ${lookedIn}` };
  }
  return {
    ok: false,
    detail:
      `${homes.length} unlisted home${homes.length === 1 ? "" : "s"} beside the listed ones: ` +
      `${homes.map(wordUnlistedHome).join("; ")}. Add each to "homes" in ${ctx.config._path || CONFIG_PATH} ` +
      `with its "project": a stored event keeps the project it was first filed under`,
  };
}

function wordUnlistedHome({ home, events }) {
  const counts = Object.entries(events).map(([harness, count]) => `${count} ${harness} event${count === 1 ? "" : "s"}`);
  return `${tildify(home)} (${counts.join(", ")})`;
}

// What "extra homes" says of a file the sync would skip.
const notInHome = (path) => `skipped, not a file inside its home: ${path}`;
const cannotRead = (path, error) => `cannot read ${path}: ${error.message}`;

// Why one file of a home is skipped, or null once `read` has read it. `readPath`
// is the path `read` reads, and so the one checked. `path` is the name reported.
async function skippedFile(home, { path, readPath }, read) {
  if (!fileInHome(home, readPath)) return notInHome(path);
  try {
    await read();
    return null;
  } catch (err) {
    return cannotRead(path, err);
  }
}

// Reads each file of a home the way an extractor does, and names those it would
// skip.
async function skippedFiles(home, paths, read) {
  const problems = [];
  for (const path of paths) {
    const problem = await skippedFile(home, { path, readPath: path }, () => read(path));
    if (problem) problems.push(problem);
  }
  return problems;
}

// One read of a home per context, for "extra homes" and "models priced".
function oncePerHome(summarize) {
  const byContext = new WeakMap();
  return (ctx, home) => {
    if (!byContext.has(ctx)) byContext.set(ctx, new Map());
    const byHome = byContext.get(ctx);
    if (!byHome.has(home)) byHome.set(home, summarize(home));
    return byHome.get(home);
  };
}

const junieHome = oncePerHome(summarizeJunieHome);

// A home's Junie sessions, each read in full the way the extractor reads it.
async function summarizeJunieHome(home) {
  const root = homeInputPath("junie", home);
  const problems = [];
  const models = new Set();
  let events = 0;
  let sessions = [];
  try {
    sessions = await listSessions(root);
  } catch (err) {
    problems.push(`cannot list Junie sessions of ${home}: ${err.message}`);
  }
  const index = await readIndex(root, home);
  for (const session of sessions.filter(({ eventsPath }) => eventsPath)) {
    const file = { path: session.eventsPath, readPath: session.realPath };
    const problem = await skippedFile(home, file, async () => {
      const summary = await summarizeHomeSession(session, await sessionMeta(session, index, home));
      events += summary.events;
      for (const model of summary.models) models.add(model);
    });
    if (problem) problems.push(problem);
  }
  return { events, models, problems };
}

const codexHome = oncePerHome(summarizeCodexHome);

// A home's Codex rollouts, each read in full the way the extractor reads it.
async function summarizeCodexHome(home) {
  const problems = [];
  const pairs = new Map();
  let events = 0;
  let rollouts = [];
  try {
    rollouts = await listRollouts(homeInputPath("codex", home));
  } catch (err) {
    problems.push(`cannot list Codex rollouts of ${home}: ${err.message}`);
  }
  const paths = rollouts.map((rollout) => rollout.path);
  const skipped = await skippedFiles(home, paths, async (path) => {
    const summary = await summarizeHomeRollout(path);
    events += summary.events;
    for (const [key, pair] of summary.pairs) pairs.set(key, pair);
  });
  return { events, pairs, problems: [...problems, ...skipped] };
}

function isDirectory(path) {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

// Whether a directory entry is there at all, a dangling symlink included.
function isPresent(path) {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

// --- helpers -------------------------------------------------------------

// One walk of the transcripts producing everything the checks need: the dedupe
// totals AND the set of models in use. Previously these were two functions that
// each read and fully parsed every line (review finding C3).
//
// Records of one request that differ only in output tokens are a request
// written while it streamed (bug 0004): counted apart, not as a conflict, and
// left out of the four totals the ratio check divides, which measure the repeat
// of usage per content block and would be skewed by the partial records. A
// conflict is a difference in any counter other than output: input, cache
// read, each of the two cache-write counters the extractor prices, and the
// cache-creation total they are split from.
export async function scanTranscripts(root) {
  const requests = new Map(); // dedupeKey -> per-request tally, see tally()
  const models = new Set();
  let usageConflicts = 0;

  for (const file of await listTranscripts(root)) {
    for await (const { line } of readAppendedLines({ store: NO_CURSORS, path: file, full: true })) {
      const rec = parseRecord(line);
      if (!rec) continue;
      models.add(rec.model);
      const request = requests.get(rec.dedupeKey);
      if (request && request.sig !== nonOutputSignature(rec)) usageConflicts++;
      requests.set(rec.dedupeKey, tally(request, rec));
    }
  }

  const totals = {
    output: 0,
    cacheCreation: 0,
    naiveOutput: 0,
    naiveCacheCreation: 0,
    uniqueRequests: requests.size,
    multiUsageRequests: 0,
    partialOutputRequests: 0,
    usageConflicts,
  };
  for (const request of requests.values()) {
    if (request.count > 1) totals.multiUsageRequests++;
    if (request.outputs.size > 1) {
      totals.partialOutputRequests++;
      continue;
    }
    totals.output += request.output;
    totals.cacheCreation += request.cacheCreation;
    totals.naiveOutput += request.naiveOutput;
    totals.naiveCacheCreation += request.naiveCacheCreation;
  }
  return { totals, models };
}

function nonOutputSignature(rec) {
  return [
    rec.event.input_tokens,
    rec.event.cache_read_tokens,
    rec.event.cache_write_5m_tokens,
    rec.event.cache_write_1h_tokens,
    rec.usage.cache_creation_input_tokens,
  ].join(",");
}

// A request's tally after one more of its records: the deduped output and
// cache creation are those of its fullest record, as the extractor's event is.
function tally(request, rec) {
  const output = rec.usage.output_tokens || 0;
  const cacheCreation = rec.usage.cache_creation_input_tokens || 0;
  if (!request) {
    return {
      sig: nonOutputSignature(rec),
      outputs: new Set([output]),
      count: 1,
      output,
      cacheCreation,
      naiveOutput: output,
      naiveCacheCreation: cacheCreation,
    };
  }
  const fuller = output > request.output;
  return {
    ...request,
    outputs: new Set([...request.outputs, output]),
    count: request.count + 1,
    output: fuller ? output : request.output,
    cacheCreation: fuller ? cacheCreation : request.cacheCreation,
    naiveOutput: request.naiveOutput + output,
    naiveCacheCreation: request.naiveCacheCreation + cacheCreation,
  };
}

function countModels(table) {
  let n = 0;
  for (const p of Object.values(table || {})) n += Object.keys(p.models || {}).length;
  return n;
}

function fmtM(n) {
  return (n / 1e6).toFixed(2) + "M";
}

/**
 * Compare each pinned override against the live table, and split the result:
 * `drift` are pins whose rates now diverge from the table (fix the pin);
 * `unverifiable` are pins the table has no entry for, so rot cannot be detected
 * — reported, never silently skipped (review finding C4). A pin deliberately
 * does not track the table; the point is to notice when it should.
 */
export function overrideDrift(pricing) {
  const drift = [];
  const unverifiable = [];
  const pins = Object.entries(pricing.overrides || {});
  for (const [key, ov] of pins) {
    const live = pricing.tableCard(key);
    if (!live) {
      unverifiable.push(key);
      continue;
    }
    for (const f of ["input", "output", "cache_read", "cache_write"]) {
      const pinned = ov[f];
      const table = live.base[f];
      if (pinned != null && table != null && Math.abs(pinned - table) > 1e-9) {
        drift.push(`${key} ${f}: pinned ${pinned} vs table ${table}`);
      }
    }
  }
  return { pins: pins.length, checked: pins.length - unverifiable.length, drift, unverifiable };
}

// Redact the password from a DSN for display.
//
// Must NOT use a lazy /[^@]+@/ for the password: a password containing '@'
// (legal, and common in generated passwords) would end the match early and
// print the remainder of the secret verbatim. The host separator is the LAST
// '@' in the string, so anchor on that.
//
// What the driver takes for the password is masked first, by its own reading of
// the DSN: a query parameter can spell `password` encoded, and a password before
// the '@' can look like one. The '@' rule then covers what the driver refuses.
export function redactDsn(dsn) {
  const masked = maskAsDriverReads(String(dsn));
  const schemeEnd = masked.indexOf("://");
  const at = masked.lastIndexOf("@");
  if (schemeEnd === -1 || at === -1 || at < schemeEnd) return masked;

  const userinfo = masked.slice(schemeEnd + 3, at);
  const colon = userinfo.indexOf(":");
  if (colon === -1) return masked; // no password present

  return `${masked.slice(0, schemeEnd + 3)}${userinfo.slice(0, colon)}:***${masked.slice(at)}`;
}

// The DSN unchanged when it holds no password the driver would use.
function maskAsDriverReads(dsn) {
  const parsed = parseDsn(dsn);
  // Refused by the driver, but still printed with its error.
  if (!parsed) return dsn.replace(/([?&]password=)[^&]*/g, "$1***");
  const { url, href } = parsed;
  if (!url.password && !url.searchParams.has("password")) return dsn;

  if (url.password) url.password = "***";
  // Part by part, so that the other parameters stay as they are written.
  url.search = url.search.slice(1).split("&").map(maskParameter).join("&");
  // The driver ignores it, and it can be the rest of a password with a '#'.
  url.hash = "";
  return href();
}

function maskParameter(parameter) {
  if (!new URLSearchParams(parameter).has("password")) return parameter;
  return `${parameter.split("=")[0]}=***`;
}
