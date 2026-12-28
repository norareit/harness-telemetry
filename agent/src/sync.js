// The pipeline: sources -> pricing -> local archive/outbox -> Postgres.
//
// The two halves are deliberately independent:
//   * Extraction + local archive ALWAYS runs, network or not. Given Claude Code
//     prunes transcripts after ~30 days, the JSONL archive is the only durable
//     history past that window.
//   * Shipping clears the `synced` flag only on a confirmed upsert. Offline, rows
//     just accumulate; the whole backlog drains on the next successful run. The
//     stable PK makes replays idempotent.

import { loadConfig } from "./config.js";
import { loadConfiguredPricing, hasTokens } from "./pricing.js";
import { LocalStore } from "./local-store.js";
import { PostgresSink } from "./sink-postgres.js";
import { scenarioRows } from "./counterfactual.js";
import { extractAll } from "./extraction.js";
import { ingestEvent, ingestRead } from "./ingest.js";
import { eventKey, readKey } from "./record.js";
import { featureEnabled } from "./features.js";
import { HOMES_KEY, recordEventHomes } from "./event-homes.js";
import { readTrace, tracesOf } from "./traces.js";

// The first sync after feature 0012 reads every transcript again, once, so that
// the events already stored get a run and a role and the reads of the
// transcripts on disk are recorded. Set when that pass has run to the end.
const MIGRATION_KEY = "migration:0012-runs-and-reads";

// Set, before its extraction, by a sync that ran with the flag `reads` disabled, so that the first sync with it
// enabled again reads every source again and records the reads it missed. It does not start with `watermark:`, so
// a reset of the cursors keeps it. Deleted once an extraction has run to the end.
export const READS_MISSED_KEY = "features:reads:missed";

// Epoch seconds as a number, stored as a string by setKV like the OpenCode
// watermark. doctor reads it back and diffs against now().
const nowEpoch = () => Math.floor(Date.now() / 1000);

// Store the labels of every trace (unit 0022), each trace in a transaction of its own, and count them into `counts`.
// A trace that is refused or cannot be read is passed over, and doctor's "unit traces" check names it.
async function storeLabels({ store, config, counts }) {
  const options = { device: config.device, detectRoot: config.project?.detectRoot !== false };
  for (const trace of tracesOf(config)) {
    let labels;
    try {
      ({ labels } = await readTrace(trace, options));
    } catch {
      continue; // Left for the next sync.
    }
    store.transaction(() => {
      for (const label of labels) counts[store.recordLabel(label)]++;
    });
  }
}

/**
 * @param {object} opts
 * @param {boolean} opts.full   ignore cursors, re-scan everything (backfill)
 * @param {boolean} opts.noShip skip the Postgres upload (local archive only)
 */
export async function runSync({ full = false, noShip = false } = {}) {
  const config = await loadConfig();
  const pricing = await loadConfiguredPricing(config);
  const store = new LocalStore();
  const startedAt = nowEpoch();
  const readsEnabled = featureEnabled(config, "reads");
  const unitsEnabled = featureEnabled(config, "units");

  const report = {
    device: config.device,
    full,
    lastRunAt: null, // epoch seconds stamped after extraction (plans/007)
    lastShipOkAt: null, // epoch seconds stamped after a clean ship (plans/007)
    extracted: {},
    recorded: { new: 0, changed: 0, unchanged: 0 },
    reads: { new: 0, changed: 0, unchanged: 0 }, // feature 0012
    shippedReads: 0,
    unsyncedReads: 0,
    labels: { new: 0, unchanged: 0 }, // unit 0022
    shippedLabels: 0,
    unsyncedLabels: 0,
    shippedHomes: 0,
    unsyncedHomes: 0,
    frozen: 0, // re-extracted events whose stored valuation was reused
    scenariosInvalidated: 0, // events whose tokens changed, dropping stale scenarios
    unpriced: new Set(),
    shipped: 0,
    unsynced: 0,
    shipError: null,
    scenarioRows: 0,
    shippedScenarios: 0,
    unsyncedScenarios: 0,
    unresolvedScenarios: [],
    prunedScenarios: [],
  };
  if (!readsEnabled) report.readsDisabled = true;
  if (!unitsEnabled) report.unitsDisabled = true;

  // A backfill, and the one-time re-read of the migration, ignore the cursors.
  const migrating = store.getKV(MIGRATION_KEY) === null;
  // The first sync with reads enabled after one that ran with them disabled reads everything again too.
  const readsMissed = readsEnabled && store.getKV(READS_MISSED_KEY) !== null;
  const rereadAll = full || migrating || readsMissed;
  if (rereadAll) store.resetCursors();
  // Set before the extraction, so that one that commits some sources and then fails still leaves it set.
  if (!readsEnabled) store.setKV(READS_MISSED_KEY, startedAt);

  // Event keys whose pricing inputs changed on this run (an OpenCode boundary
  // row self-corrected, say). Their frozen scenario rows are now stale and must
  // be dropped before the scenario pass regenerates them — see below (C1).
  const invalidated = new Set();

  try {
    report.extracted = await extractAll({
      store,
      config,
      full: rereadAll,
      // One transaction around the whole extraction pass of a source, cursors
      // included. record() is ~12.5ms per event unbatched because WAL fsyncs
      // each implicit transaction: a cold start cost 53.7s, of which only ~0.5s
      // was actually reading the sources. Cursors must be inside the same
      // transaction, see LocalStore.transactionAsync for why committing them
      // separately could permanently skip events.
      transact: (work) => store.transactionAsync(work),
      onRead: (raw) => {
        if (!readsEnabled) return;
        const read = ingestRead({ raw, stored: store.storedRead(readKey(raw)), device: config.device });
        report.reads[store.recordRead(read)]++;
      },
      onEvent: (raw, billing) => {
        // plans/004: an event is valued ONCE. ingestEvent reuses the stored
        // valuation when the pricing inputs are unchanged and prices afresh
        // otherwise, which matters because re-extraction is routine, not
        // exceptional: `backfill` re-yields the entire history, and OpenCode
        // re-yields its watermark boundary row on every single run.
        // Deliberate re-valuation is `harness-usage reprice`, never a side
        // effect of reading.
        const key = eventKey(raw);
        const { event, frozen } = ingestEvent({
          raw,
          stored: store.storedEvent(key),
          pricing,
          billing,
          device: config.device,
        });
        if (frozen) report.frozen++;

        // A zero-token event costs $0 under any rate, so it is not reported (plan 024).
        if (event.priced_by === "none" && event.billing !== "local" && hasTokens(raw)) {
          report.unpriced.add(`${raw.provider}/${raw.model}`);
        }

        const state = store.record(event);
        report.recorded[state]++;
        // An EXISTING event that re-priced (the stored valuation was not
        // reused, so `frozen` is false) means its pricing inputs moved. Its
        // scenario rows are keyed off the same event and are now stale, so mark
        // for invalidation. A 'changed' with `frozen` true is a non-pricing
        // field (branch, sidechain) moving, which scenarios ignore.
        if (state === "changed" && !frozen) invalidated.add(key);
      },
    });

    if (migrating) store.setKV(MIGRATION_KEY, nowEpoch());
    if (readsMissed) store.deleteKV(READS_MISSED_KEY);

    if (unitsEnabled) {
      if (store.getKV(HOMES_KEY) === null) {
        await store.transactionAsync(() => recordEventHomes({ store, config }));
      }
      await storeLabels({ store, config, counts: report.labels });
    }

    // Liveness stamp (plans/007). The agent ran to the end of extraction —
    // written on `--no-ship` runs too, because extraction is the half that
    // always runs. This is what makes a silently-dead timer visible: the outbox
    // and Postgres both freeze at the last good run and look healthy, but this
    // clock stops. resetCursors() deletes only watermark:%, so a backfill keeps
    // it. doctor's "last sync" check reads it back.
    report.lastRunAt = nowEpoch();
    store.setKV("sync:last_run", report.lastRunAt);
    // When this extraction began: a call that completes after it cannot have
    // been recorded, which doctor's "reads recorded" check allows for.
    store.setKV("sync:last_run_started", startedAt);

    // NOTE (plans/004): there is deliberately NO reprice pass here.
    //
    // Events are priced once, in the extraction loop above, and never
    // recomputed. Postgres is a ledger of what each request would have cost
    // WHEN IT HAPPENED. plans/003 repriced everything on every run, which meant
    // a vendor price change silently rewrote history — storing the rates did
    // not prevent that, because the upsert overwrites rate_* alongside cost_usd.
    //
    // "What would this cost at today's rates" is still answerable on demand via
    // `harness-usage compare`, without mutating anything. Deliberate correction
    // — a pricing bug, or a newly added override — is `harness-usage reprice`.

    // --- counterfactual scenarios (plans/002, frozen per plans/004) ---------
    // Derived, but frozen like events: a pair is priced once and kept. Only
    // pairs that do not exist yet are computed, so a sync with no new events
    // does no scenario work at all.
    //
    // A scenario added later CANNOT be priced historically — no archive of past
    // rate tables exists — so such rows carry a priced_at far after their event's
    // ts. That is the visible marker of a non-contemporaneous comparison.
    // Stale counterfactuals first: an event whose tokens changed keeps its
    // scenario rows frozen otherwise (existingScenarioPairs would skip them),
    // leaving the dashboard comparing a corrected actual against an uncorrected
    // alternative (C1). Dropping them here lets the incremental pass below
    // regenerate them with a fresh priced_at.
    if (invalidated.size) {
      report.scenariosInvalidated = store.dropScenariosFor([...invalidated]);
    }

    const scenarios = config.scenarios || [];
    if (scenarios.length) {
      const pruned = store.pruneScenarios(scenarios);
      if (pruned.length) report.prunedScenarios = pruned;

      const unresolved = scenarios.filter((s) => !pricing.resolveKey(s).card);
      report.unresolvedScenarios = unresolved;

      const rows = scenarioRows({
        events: store.allEvents(),
        pricing,
        scenarios: scenarios.filter((s) => !unresolved.includes(s)),
        alreadyPriced: store.existingScenarioPairs(),
      });
      store.recordScenarios(rows);
      report.scenarioRows = rows.length;
    }

    // --- ship ------------------------------------------------------------
    const pending = store.unsynced();
    const pendingScenarios = store.unsyncedScenarios();
    const pendingReads = store.unsyncedReads();
    const pendingLabels = store.unsyncedLabels();
    const pendingHomes = store.unsyncedHomes();
    report.unsynced = pending.length;
    report.unsyncedScenarios = pendingScenarios.length;
    report.unsyncedReads = pendingReads.length;
    report.unsyncedLabels = pendingLabels.length;
    report.unsyncedHomes = pendingHomes.length;

    const haveWork = [pending, pendingScenarios, pendingReads, pendingLabels, pendingHomes].some((list) => list.length);
    if (!noShip && haveWork && config.postgres.dsn) {
      let sink;
      try {
        sink = new PostgresSink(config);
        // Events first — scenario rows carry a foreign key onto them.
        if (pending.length) {
          await sink.upsert(pending.map((p) => p.event));
          store.markSynced(pending.map((p) => p.pk));
          report.shipped = pending.length;
          report.unsynced = 0;
        }
        // After the events, whose rows they complete.
        if (pendingHomes.length) {
          await sink.upsertHomes(pendingHomes.map(({ pk, ...row }) => row));
          store.markHomesSynced(pendingHomes.map((entry) => entry.pk));
          report.shippedHomes = pendingHomes.length;
          report.unsyncedHomes = 0;
        }
        if (pendingScenarios.length) {
          await sink.upsertScenarios(pendingScenarios.map((p) => p.row));
          store.markScenariosSynced(
            pendingScenarios.map(({ pk, scenario }) => ({ pk, scenario })),
          );
          report.shippedScenarios = pendingScenarios.length;
          report.unsyncedScenarios = 0;
        }
        if (pendingReads.length) {
          await sink.upsertReads(pendingReads.map((entry) => entry.read));
          store.markReadsSynced(pendingReads.map((entry) => entry.pk));
          report.shippedReads = pendingReads.length;
          report.unsyncedReads = 0;
        }
        if (pendingLabels.length) {
          await sink.upsertLabels(pendingLabels.map((entry) => entry.label));
          store.markLabelsSynced(pendingLabels.map((entry) => entry.pk));
          report.shippedLabels = pendingLabels.length;
          report.unsyncedLabels = 0;
        }
      } catch (err) {
        report.shipError = err.message;
      } finally {
        if (sink) await sink.close();
      }
    } else if (!noShip && haveWork && !config.postgres.dsn) {
      report.shipError = "postgres.dsn not configured — rows queued locally";
    }

    // Liveness stamp (plans/007): shipping completed with nothing left queued.
    // Written on a clean upsert AND on the "nothing to send" case (the tailnet
    // was reachable, or there was simply no work) — either way no rows are
    // stranded. NOT written on `--no-ship` (rows may be waiting by design) nor
    // when no DSN is configured (there is no ship to succeed). doctor's "last
    // ship" check reads it back and is skipped entirely when no DSN is set.
    if (!noShip && config.postgres.dsn && !report.shipError) {
      report.lastShipOkAt = nowEpoch();
      store.setKV("sync:last_ship_ok", report.lastShipOkAt);
    }
  } finally {
    store.close();
  }

  report.unpriced = [...report.unpriced].sort();
  return report;
}
