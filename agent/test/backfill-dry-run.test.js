// backfill-dry-run.test.js — the field-by-field comparison behind `backfill --dry-run` (unit 0006).

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEvent } from "../src/record.js";
import { fieldChanges } from "../src/backfill-dry-run.js";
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
