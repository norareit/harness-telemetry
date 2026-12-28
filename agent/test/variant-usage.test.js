// variant-usage.test.js: what of a project's stored records is variant usage (unit 0032, requirements 1 and 7).

import { test } from "node:test";
import assert from "node:assert/strict";
import { variantUsage } from "../scripts/lib/variant-usage.mjs";

const FROM = "/work/app";
const TO = "/work/app-variants";
// In a directory named `variants`, so that only its being the device's own keeps it.
const OWN = "/u/variants/me";
const VARIANT_HOME = "/u/unit/variants/opus-1";
const BOX = "/u/sandbox";

const event = (message_id, over = {}) => ({
  harness: "claude-code", session_id: "s1", message_id, device: "d", home: BOX, project: FROM, cost_usd: 1, ...over,
});
const label = (over = {}) => ({
  harness: "claude-code", session_id: "s1", home: BOX, project: FROM, variant: null, role: "implementer", ...over,
});
const read = (call_id, over = {}) => ({
  harness: "claude-code", session_id: "s1", call_id, project: FROM, ...over,
});

const select = ({ events = [], labels = [], reads = [] }) =>
  variantUsage({ events, labels, reads }, { from: FROM, to: TO, ownHome: OWN });

const ids = ({ events, labels, reads }) => ({
  events: events.map((row) => row.message_id),
  labels: labels.map((row) => row.role),
  reads: reads.map((row) => row.call_id),
});

test("every event and label of a variant home moves, also in a session without a label that names a variant", () => {
  const home = { home: VARIANT_HOME };
  const found = select({
    events: [event("e1", home), event("e2", { ...home, session_id: "s2" })],
    labels: [label(home), label({ ...home, session_id: "no-usage", role: "planner" })],
  });
  assert.deepEqual(ids(found), { events: ["e1", "e2"], labels: ["implementer", "planner"], reads: [] });
});

test("in another extra home a session with a label that names a variant moves whole, and the others stay", () => {
  const found = select({
    events: [
      event("whole"),
      event("beside", { session_id: "s2" }),
      event("other-harness", { harness: "codex" }),
      event("other-home", { home: "/u/other" }),
    ],
    labels: [
      label({ variant: "opus" }),
      label({ role: "reviewer" }),
      label({ session_id: "s2", role: "no-variant" }),
      label({ harness: "codex", role: "other-harness" }),
      label({ home: "/u/other", role: "other-home" }),
    ],
  });
  assert.deepEqual(ids(found), { events: ["whole"], labels: ["implementer", "reviewer"], reads: [] });
});

test("the own home, no home, `variants` higher up in a path and a third project stay", () => {
  const rows = [
    { home: OWN }, { home: null, session_id: "s2" }, { home: "/u/variants/group/h1", session_id: "s3" },
  ];
  const found = select({
    events: [
      ...rows.map((over, index) => event(`e${index}`, over)),
      event("third", { home: VARIANT_HOME, project: "/work/other" }),
    ],
    // Each names a variant, and the own home's and the one without one still stay.
    labels: [
      label({ home: OWN, variant: "opus" }),
      label({ home: VARIANT_HOME, project: "/work/other", variant: "opus" }),
    ],
  });
  assert.deepEqual(ids(found), { events: [], labels: [], reads: [] });
});

test("a read moves with its session, for an event that moves now and for one moved before", () => {
  const found = select({
    events: [
      event("now", { home: VARIANT_HOME }),
      event("before", { home: VARIANT_HOME, session_id: "s2", project: TO }),
      event("stays", { session_id: "s3" }),
    ],
    reads: [
      read("now"), read("before", { session_id: "s2" }), read("stays", { session_id: "s3" }),
      read("other-harness", { harness: "codex" }),
    ],
  });
  assert.deepEqual(ids(found), { events: ["now"], labels: [], reads: ["now", "before"] });
});

test("an event, a label and a read stored later for a moved session move, each alone", () => {
  const moved = { project: TO };
  const session = {
    events: [event("moved", moved)],
    labels: [label({ ...moved, variant: "opus" })],
  };
  const later = (kind, row) => ids(select({ ...session, [kind]: [...(session[kind] ?? []), row] }));
  assert.deepEqual(later("events", event("late")), { events: ["late"], labels: [], reads: [] });
  assert.deepEqual(later("labels", label({ role: "late" })), { events: [], labels: ["late"], reads: [] });
  assert.deepEqual(later("reads", read("late")), { events: [], labels: [], reads: ["late"] });
});

test("a label of a session without an event, in a home that is no variant home, stays", () => {
  const found = select({ labels: [label({ variant: "opus" })] });
  assert.deepEqual(ids(found), { events: [], labels: [], reads: [] });
});

test("the figures per home and the totals", () => {
  const home = { home: VARIANT_HOME };
  const found = select({
    events: [
      event("b1", { cost_usd: 2 }),
      event("a1", { ...home, session_id: "s2" }),
      event("a2", { ...home, session_id: "s2", cost_usd: 3 }),
      event("a3", { ...home, session_id: "s3", cost_usd: 0.5 }),
    ],
    labels: [label({ variant: "opus" }), label({ ...home, session_id: "s2" })],
    reads: [read("r1", { session_id: "s2" }), read("r2", { session_id: "s2" }), read("r3")],
  });
  assert.deepEqual(found.homes, [
    { home: BOX, events: 1, sessions: 1, labels: 1, reads: 1, cost: 2 },
    { home: VARIANT_HOME, events: 3, sessions: 2, labels: 1, reads: 2, cost: 4.5 },
  ]);
  assert.deepEqual(found.totals, { events: 4, sessions: 3, labels: 2, reads: 3, cost: 6.5 });
});
