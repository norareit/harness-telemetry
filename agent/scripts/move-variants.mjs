// Move a project's variant usage to a project of its own (unit 0032).
//
// A unit of AgentRite that is run in variants to compare models is filed under
// the project itself. This moves the events, labels and reads of those runs
// from --from to --to, in the local store and on the server. What counts as
// variant usage is in scripts/lib/variant-usage.mjs.
//
// Unlike the other repair scripts it writes to Postgres itself: a moved label
// has a new key, and the sync removes none. The server is moved first, so that
// a run that stopped is completed by running it again. It needs the feature
// flag `units`.
//
// --- Use ---------------------------------------------------------------------
//
//   systemctl --user stop harness-usage.timer     # or: launchctl bootout …
//   harness-usage sync                            # until it reports "ship: nothing to send"
//   cp -R ~/.local/share/harness-usage ~/.local/share/harness-usage.bak
//   # and a dump of the server, see "Backups" in the README
//   node agent/scripts/move-variants.mjs --from ~/projects/app --to ~/projects/app-variants          # dry run
//   node agent/scripts/move-variants.mjs --from ~/projects/app --to ~/projects/app-variants --apply
//   harness-usage sync
//
// --to is a name, kept as given with `~` expanded: it need not exist.
//
// An empty queue is not enough: the server has to hold what was shipped, so not
// after a row was changed there by hand or an older dump was restored. See
// "Moving variant runs to a project of their own" in the README.

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { DATA_DIR, expandHome, loadConfig } from "../src/config.js";
import { disabledReason, featureEnabled } from "../src/features.js";
import { homeOf } from "../src/homes.js";
import { copyStore } from "../src/local-store.js";
import { eventKey, readKey } from "../src/record.js";
import { PostgresSink } from "../src/sink-postgres.js";
import { moveOnServer } from "./lib/move-on-server.mjs";
import { planStoreMove, writeStoreMove } from "./lib/move-in-store.mjs";
import { legacyHashes } from "./lib/rewrite-archive.mjs";
import { variantUsage } from "./lib/variant-usage.mjs";

const USAGE = "usage: move-variants.mjs --from PROJECT --to PROJECT [--data-dir DIR] [--apply]";

/** Why the run ends without having written anything, and with which exit status. */
class Refusal extends Error {
  constructor(message, status = 1) {
    super(message);
    this.status = status;
  }
}

function parsedArgs(argv) {
  const options = {
    from: { type: "string" }, to: { type: "string" }, "data-dir": { type: "string" }, apply: { type: "boolean" },
  };
  let values;
  try {
    ({ values } = parseArgs({ args: argv, options }));
  } catch (error) {
    throw new Refusal(`${error.message}\n${USAGE}`, 2);
  }
  if (!values.from || !values.to) throw new Refusal(USAGE, 2);
  return {
    from: expandHome(values.from),
    to: expandHome(values.to),
    dataDir: values["data-dir"] ?? DATA_DIR,
    apply: values.apply === true,
  };
}

// Before anything else of an --apply, so that no run stops halfway for want of a server it never had.
async function reachableSink(config) {
  let sink;
  try {
    sink = new PostgresSink(config);
    await sink.ping();
    return sink;
  } catch (error) {
    await sink?.close();
    throw new Refusal(`Postgres cannot be reached: ${error.message || error.code}`);
  }
}

// What `read` finds in the store, opened in a copy: opening the store itself would create files beside it.
function inStoreCopy(dataDir, read) {
  const path = join(dataDir, "state.sqlite");
  if (!existsSync(path)) throw new Refusal(`no local store at ${path}`);
  const copyDir = mkdtempSync(join(tmpdir(), "harness-usage-move-"));
  try {
    copyStore(dataDir, copyDir);
    const db = new DatabaseSync(join(copyDir, "state.sqlite"));
    try {
      return read(db);
    } finally {
      db.close();
    }
  } finally {
    rmSync(copyDir, { recursive: true, force: true });
  }
}

// Those of `records` that are queued in `table`, by the key its rows have.
function queuedOf(db, table, key, records) {
  const keys = new Set(db.prepare(`SELECT pk FROM ${table} WHERE synced = 0`).all().map((row) => row.pk));
  return records.filter((record) => keys.has(key(record)));
}

// The variant usage under `from`, with what of it is queued, the writes to the store that move it, and the hashes that
// forbid them.
function survey({ dataDir, from, to }) {
  return inStoreCopy(dataDir, (db) => {
    const payloads = (table) => db.prepare(`SELECT payload FROM ${table}`).all().map((row) => JSON.parse(row.payload));
    const records = {
      events: payloads("outbox"), labels: payloads("outbox_label"), reads: payloads("outbox_read"),
    };
    const usage = variantUsage(records, { from, to, ownHome: homeOf({ home: null }) });
    const storeMove = planStoreMove({ dataDir, moved: usage, from, to });
    const queued = {
      events: queuedOf(db, "outbox", eventKey, usage.events),
      reads: queuedOf(db, "outbox_read", readKey, usage.reads),
    };
    return { usage, queued, storeMove, legacy: legacyHashes(db, "archived") };
  });
}

function figuresLine({ events, sessions, labels, reads, cost }, name) {
  const counts = [events, sessions, labels, reads].map((count) => String(count).padStart(8));
  return `${counts.join("  ")}  ${cost.toFixed(4).padStart(10)}  ${name}`;
}

function printFigures({ dataDir, from, to }, { homes, totals }) {
  console.log(`data dir: ${dataDir}\nfrom:     ${from}\nto:       ${to}\n`);
  console.log("  events  sessions    labels     reads    cost_usd  home");
  for (const row of homes) console.log(figuresLine(row, row.home));
  console.log(`${figuresLine(totals, "total")}\n`);
}

async function move(args, sink) {
  const { usage, queued, storeMove, legacy } = survey(args);
  printFigures(args, usage);
  if (![usage.events, usage.labels, usage.reads].some((list) => list.length)) {
    console.log(`nothing to move: no variant usage is filed under ${args.from}.`);
    return;
  }
  if (legacy) {
    throw new Refusal(`${legacy} archive hash(es) of an earlier form: refusing, the archive would be appended again`);
  }
  if (!args.apply) {
    console.log("dry run: nothing written. Re-run with --apply.");
    return;
  }
  await moveOnServer(sink, { ...usage, queued }, args);
  const db = new DatabaseSync(join(args.dataDir, "state.sqlite"));
  try {
    db.exec("PRAGMA busy_timeout = 5000;");
    writeStoreMove(db, storeMove);
  } finally {
    db.close();
  }
  console.log("applied. Run `harness-usage sync` to ship what is still queued.");
}

async function run(argv) {
  const args = parsedArgs(argv);
  const config = await loadConfig();
  if (!featureEnabled(config, "units")) throw new Refusal(disabledReason("units", config._path));
  if (args.from === args.to) throw new Refusal(`the source and the target are the same: ${args.from}`);
  const sink = args.apply ? await reachableSink(config) : null;
  try {
    await move(args, sink);
  } finally {
    await sink?.close();
  }
}

try {
  await run(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exitCode = error.status ?? 1;
}
