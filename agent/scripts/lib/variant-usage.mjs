// What of a project's stored records is variant usage (unit 0032): the runs of a unit of AgentRite in variants, told
// by the home they were read from and by their labels, not by their branch, which not every harness stores. Pure.

import { basename, dirname } from "node:path";

const sessionInHome = ({ home, harness, session_id }) => JSON.stringify([home, harness, session_id]);
const sessionOf = ({ harness, session_id }) => JSON.stringify([harness, session_id]);

/**
 * The records under project `from` that are variant usage, and their figures per home and in total. The records are
 * those under `from` and under `to`, as stored: what an earlier run moved to `to` still says which session a later
 * record under `from` belongs to. `ownHome` is the device's own home, as events and labels name it.
 *
 * Variant usage is every event and label of a variant home (an extra home directly in a directory named `variants`),
 * in another extra home every session with a label that names a variant, and the reads of those events' sessions.
 *
 * @returns {{ events:object[], labels:object[], reads:object[], homes:object[], totals:object }}
 */
export function variantUsage({ events, labels, reads }, { from, to, ownHome }) {
  const ofEither = (record) => record.project === from || record.project === to;
  const isExtra = ({ home }) => Boolean(home) && home !== ownHome;
  const inVariantHome = (record) => isExtra(record) && basename(dirname(record.home)) === "variants";

  const named = new Set(labels.filter((label) => ofEither(label) && label.variant != null).map(sessionInHome));
  const inVariantSession = (record) => isExtra(record) && named.has(sessionInHome(record));

  const usage = events.filter((event) => ofEither(event) && (inVariantHome(event) || inVariantSession(event)));
  const used = new Set(usage.map(sessionInHome));
  // A read stores no home, so its session alone says whether it moves.
  const homeOfSession = new Map(usage.map((event) => [sessionOf(event), event.home]));

  const moved = {
    events: usage.filter((event) => event.project === from),
    labels: labels.filter((label) => label.project === from &&
      (inVariantHome(label) || (inVariantSession(label) && used.has(sessionInHome(label))))),
    reads: reads.filter((read) => read.project === from && homeOfSession.has(sessionOf(read))),
  };
  const homes = figures(moved, (read) => homeOfSession.get(sessionOf(read)));
  return { ...moved, homes, totals: total(homes) };
}

const COUNTS = ["events", "sessions", "labels", "reads", "cost"];

// The moved records per home, sorted by home.
function figures({ events, labels, reads }, homeOfRead) {
  const homes = new Map();
  const of = (home) => {
    if (!homes.has(home)) homes.set(home, { home, events: 0, sessions: new Set(), labels: 0, reads: 0, cost: 0 });
    return homes.get(home);
  };
  for (const event of events) {
    const row = of(event.home);
    row.events++;
    row.sessions.add(sessionOf(event));
    row.cost += event.cost_usd ?? 0;
  }
  for (const label of labels) of(label.home).labels++;
  for (const read of reads) of(homeOfRead(read)).reads++;
  return [...homes.values()]
    .sort((left, right) => (left.home < right.home ? -1 : 1))
    .map((row) => ({ ...row, sessions: row.sessions.size }));
}

function total(homes) {
  return Object.fromEntries(COUNTS.map((count) => [count, homes.reduce((sum, row) => sum + row[count], 0)]));
}
