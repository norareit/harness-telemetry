// backfill-dry-run.test.js: the field-by-field comparison behind `backfill --dry-run` (unit 0006).

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEvent } from "../src/record.js";
import { fieldChanges, summarize } from "../src/backfill-dry-run.js";
import { event } from "./helpers.js";

const stored = () => JSON.parse(JSON.stringify(makeEvent(event({ output_tokens: 5 }))));

test("fieldChanges: equal events give no change", () => {
  assert.deepEqual(fieldChanges(stored(), makeEvent(event({ output_tokens: 5 }))), []);
});

test("fieldChanges: a changed value gives the field with both values, in field order", () => {
  const next = makeEvent(event({ output_tokens: 7, git_branch: "main" }));
  assert.deepEqual(fieldChanges(stored(), next), [
    { field: "git_branch", stored: null, next: "main" },
    { field: "output_tokens", stored: 5, next: 7 },
  ]);
});

test("fieldChanges: a key the stored payload lacks has the stored side absent", () => {
  const old = stored();
  delete old.priced_at;
  const changes = fieldChanges(old, makeEvent(event({ output_tokens: 5 })));
  assert.equal(changes.length, 1);
  assert.equal(changes[0].field, "priced_at");
  assert.equal(changes[0].stored, undefined);
  assert.equal(changes[0].next, null);
});

test("fieldChanges: a key the stored payload has and the event lacks has the next side absent", () => {
  const old = { ...stored(), legacy_field: 1 };
  const changes = fieldChanges(old, makeEvent(event({ output_tokens: 5 })));
  assert.deepEqual(changes, [{ field: "legacy_field", stored: 1, next: undefined }]);
});

// summarize reads each key's final payload from the store.
const storeOf = (finals) => ({ storedEvent: (key) => finals[key] });
const payload = (over = {}) => JSON.parse(JSON.stringify(makeEvent(event(over))));

test("summarize: a key with no initial payload is new", () => {
  const final = payload({ message_id: "n1" });
  const report = summarize({ store: storeOf({ k1: final }), before: new Map([["k1", null]]) });
  assert.deepEqual(report, { newKeys: ["claude-code s1 n1"], changed: [], fieldCounts: {} });
});

test("summarize: a changed key lists its changes and each field counts the events it differs in", () => {
  const initial = payload({ message_id: "a", output_tokens: 1 });
  const other = payload({ message_id: "b", output_tokens: 1 });
  const report = summarize({
    store: storeOf({
      ka: payload({ message_id: "a", output_tokens: 2, git_branch: "main" }),
      kb: payload({ message_id: "b", output_tokens: 3 }),
    }),
    before: new Map([["ka", initial], ["kb", other]]),
  });
  assert.deepEqual(report.newKeys, []);
  assert.deepEqual(report.changed.map(({ key }) => key), ["claude-code s1 a", "claude-code s1 b"]);
  assert.deepEqual(report.changed[1].changes, [{ field: "output_tokens", stored: 1, next: 3 }]);
  assert.deepEqual(report.fieldCounts, { git_branch: 1, output_tokens: 2 });
});

test("summarize: a key whose final payload equals its initial one is not reported", () => {
  const same = payload({ output_tokens: 1 });
  const report = summarize({ store: storeOf({ k1: payload({ output_tokens: 1 }) }), before: new Map([["k1", same]]) });
  assert.deepEqual(report, { newKeys: [], changed: [], fieldCounts: {} });
});
